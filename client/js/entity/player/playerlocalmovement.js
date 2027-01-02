// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
// Portions derived from BrowserQuest (Little Workshop) and BrowserQuest-Asky, MPL-2.0.
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, version 3 of the License.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program. See the LICENSE file in the project root,
// or <https://www.gnu.org/licenses/>.

// What only the local player does: moving on the keys, sending moves, and holding back attacks.
// installLocalPlayerOverrides() replaces these methods on that one Player instance
// (User.createPlayer()), so they are not on the prototype other players share.
import EntityMoving from '../entitymoving.js';
import Timer from '../../../shared/js/timer.js';
import { G_UPDATE_INTERVAL, G_ROUNDTRIP, G_LATENCY, G_MOVE_DELAY } from '../../constants.js';
import { game } from '../../context.js';
import Types from '../../../shared/js/gametypes.js';
import log from '../../log.js';

export function installLocalPlayerOverrides(player) {
    // A stop (entitymoving's stop(), reached through forceStop() and the like) always clears freeze. During a
    // teleport (mapStatus below 2: from the request until the player stands on the loaded destination map)
    // the player must stay frozen, so keep it set then; clientcallbacksmap.js clears it when the teleport
    // completes or is refused.
    player.stop = function () {
        const keep = this.freeze && game.mapStatus < 2;
        Object.getPrototypeOf(player).stop.call(this);
        if (keep) this.freeze = true;
    };

    player.forceStop = function () {
        // Harvest ending (finished, aborted by the server, or cancelled here
        // by moving / attacking): put back the weapon an auto-swap replaced
        // (gameinteractioncombat.js ensureHarvestWeapon()).
        const wasHarvesting =
            this.fsm === 'HARVEST' || this.startHarvestTime > 0;
        this.harvestOff();
        if (wasHarvesting) game.restoreHarvestWeapon();
        // Not gated on isMoving(): startKeyMovement() sends the "start" packet on key-down, but the
        // movement itself only starts on the next tick. On a quick tap the key is up before that,
        // and the server still needs the "stop". sendMove() drops it if no start was sent.
        // Click-to-path movement has its own packets.
        if (!this.isMovingPath()) {
            if (this.key_move_callback) this.key_move_callback(0);
        }

        // Not during a swing: _forceStop() ends in idle(), which would cut the attack animation
        // off. hit() has already stopped the movement by then.
        if (!(this.fsm === 'ATTACK' && !this.isDying && !this.isDead)) {
            this._forceStop();
        }

        // move() (below) queues a direction change by putting the orientation number in stopKeyMove
        // instead of `true`. Read it before it's cleared: a plain key release leaves `true`, with
        // nothing to resume.
        const queuedOrientation =
            typeof this.stopKeyMove === 'number' ? this.stopKeyMove : null;

        this.moveOrientation = 0;
        this.keyMove = false;
        this.stopKeyMove = false;

        // By the time forceStop() runs here, moveCharacter()'s grid-alignment
        // check has already snapped x/y onto the grid (that's what triggered
        // this stop in the first place), so it's now safe to start walking the
        // queued direction from a properly aligned tile instead of an arbitrary
        // sub-tile pixel offset.
        //
        // Deliberately not rechecking rejectMove()/moveThrottle here (see
        // scheduleMoveRetry's recheckThrottle=false below): that was already
        // checked once, at the moment the player asked to turn (see move()'s
        // stopKeyMove-queuing branch). Rechecking it again here, later, could
        // land inside that same throttle window if the tile finished aligning
        // quickly, reject the resume, and leave the player facing the new
        // direction but permanently frozen with nothing left queued to retry.
        if (queuedOrientation !== null) {
            this.scheduleMoveRetry(
                queuedOrientation,
                G_UPDATE_INTERVAL,
                null,
                false
            );
        }
    };

    player.idle = function (orientation) {
        // Not during a swing. stop() ends in idle(), and _stopPath() inside it can start an attack
        // (stop_pathing_callback -> makePlayerInteractNextTo() -> hit()), whose animation would be
        // replaced before it showed a frame. A dying character still goes idle. Mobs and NPCs use
        // the base idle(), which always runs.
        if (this.fsm === 'ATTACK' && !this.isDying && !this.isDead) return;

        EntityMoving.prototype.idle.call(this, orientation);
    };

    player.canAttack = function (time) {
        return this.isDead === false && this.attackCooldown.tryUse(time);
    };

    // Note - freeze might be needed disable for now.
    player.hit = function (orientation) {
        orientation = orientation || this.orientation;
        let self = this;

        if (this.fsm === 'ATTACK') return;

        this.setOrientation(orientation || 0);

        this.forceStop();
        this.fsm = 'ATTACK';
        this.animate('atk', this.atkSpeed, 1, function () {
            self.fsm = 'IDLE';
            self.idle(self.orientation);

            if (self.moveOrientation) {
                self.move(self.moveOrientation, true);
                return;
            }
            self.forceStop();
            self = null;
        });
        return true;
    };

    player.sendMove = function (state) {
        // Stunned: the server has stopped us already, and refuses moves.
        if (this.isStunned) {
            this.sentMove = 0;
            return;
        }
        if (state || this.sentMove !== state) {
            game.client.sendMoveEntity(this, state);
            this.sentMove = state;
        }
    };

    player.moveThrottle = function (delay) {
        if (Date.now() - this.lastMoveThrottle < delay) return true;

        this.lastMoveThrottle = Date.now();

        return false;
    };

    // Single choke point for every deferred "try to walk this way" retry used
    // below (the post-alignment resume in forceStop(), and the throttle retry
    // in move()) - one setTimeout call site instead of one per case. Just
    // re-enters move() itself once the wait is up, rather than re-deriving its
    // setOrientation/idle/startKeyMovement sequence here.
    // `isStillWanted`, if given, is rechecked right before acting in case the
    // player's input changed during the wait (e.g. clicked to walk elsewhere, or
    // turned again). `recheckThrottle` controls move()'s skipThrottleCheck
    // (inverted): only the immediate-press throttle retry wants move() to
    // recheck rejectMove()/moveThrottle() again; the post-alignment resume
    // already checked it once up front and must NOT check it again (see
    // forceStop() above for why) - move() would otherwise silently drop the
    // resume if a second throttle window happened to still be active.
    player.scheduleMoveRetry = function (
        orientation,
        delay,
        isStillWanted,
        recheckThrottle
    ) {
        clearTimeout(this.moveRetryTimeout);
        const self = this;
        this.moveRetryTimeout = setTimeout(function () {
            if (isStillWanted && !isStillWanted()) return;
            self.move(orientation, true, !recheckThrottle);
        }, delay);
    };

    // moveThrottle() has just turned down a press of `orientation`. Holding a key
    // doesn't press it again, so ask again once that is over, if it is still held.
    player.retryHeldMove = function (orientation) {
        this.scheduleMoveRetry(
            orientation,
            G_ROUNDTRIP,
            () => this.heldOrientation === orientation,
            true
        );
    };

    player.rejectMove = function () {
        if (this.fsm === 'ATTACK') {
            return true;
        }

        if (this.moveThrottle(G_ROUNDTRIP)) {
            this.forceStop();
            return true;
        }

        // Allow pathing to interrupt keyMove if we're trying to click-move
        if (this.keyMove) {
            this.forceStop(); // ← clean up before allowing path
            return false; // allow the path move
        }

        return false;
    };

    player.moveTo_ = function (x, y, callback) {
        if (this.isStunned) return;
        this.resetMovementState();
        this.heldOrientation = 0;

        if (this.rejectMove()) {
            return;
        }

        this.moveOrientation = 0;
        clearTimeout(this.attackInterval);

        log.info('background - free delay =' + G_LATENCY);

        this.walk(); // start walking anim early

        return this._moveTo(x, y, callback);
    };

    // `skipThrottleCheck` is only ever passed by scheduleMoveRetry's post-alignment
    // resume (see there): that resume already ran the mid-tile-guard/moveThrottle
    // checks below once, at the moment the player originally asked to turn, and
    // must NOT run them a second time here - a later, second throttle window could
    // still be active even though the first check passed, which would silently
    // drop the resume and freeze the player facing the new direction. An ordinary
    // key press always leaves this false and gets the normal checks.
    player.move = function (orientation, state, skipThrottleCheck) {
        // The key held: unlike moveOrientation, no stop forgets it (retryHeldMove()).
        this.heldOrientation = state ? orientation : 0;

        if (this.isDying || this.isDead) return;
        // Frozen during a teleport (gamemovement.js's freezeForTeleport()): presses are ignored, and a
        // release only clears the local key state, so nothing is walking when the player arrives.
        if (game.isTeleporting()) {
            if (!state) {
                this.keyMove = false;
                this.stopKeyMove = false;
                this.moveOrientation = 0;
                clearTimeout(this.moveRetryTimeout);
            }
            return;
        }

        // Stunned: only remember which direction is held (game/gamemovement.js
        // onStunChange()).
        if (this.isStunned) {
            this.keyMove = false;
            this.stopKeyMove = false;
            this.moveOrientation = state ? orientation : 0;
            clearTimeout(this.moveRetryTimeout);
            return;
        }

        if (state && orientation !== Types.Orientations.NONE) {
            // A new direction while still walking: don't cut the current step off, which would
            // leave the player between tiles. As on key release, set stopKeyMove, so that
            // moveCharacter() stops on the next grid point - but to the orientation number, which
            // forceStop() (above) then resumes with. `true` means nothing to resume.
            // Tests this.orientation, not keyMove/moveOrientation: when keys are rolled, the old
            // one is often released a frame before the new press, which has already cleared those
            // two.
            const isMidStep =
                !skipThrottleCheck && this.movement.inProgress && !this.isMovingPath();
            if (isMidStep && this.orientation !== orientation) {
                // Check these now, as an ordinary press does, and let the resume skip them
                // (skipThrottleCheck): a second throttle window at that point would leave the
                // player facing the new way but frozen. Not rejectMove() itself: its keyMove branch
                // force-stops the step in progress.
                if (this.fsm === 'ATTACK') return;
                if (this.moveThrottle(G_ROUNDTRIP)) {
                    this.retryHeldMove(orientation);
                    return;
                }

                this.stopKeyMove = orientation;
                return;
            }
            // Told to stop or turn at the end of this step, but it goes the right way after
            // all: just walk on. The server hasn't heard of it.
            if (isMidStep && this.stopKeyMove) {
                this.stopKeyMove = false;
                this.moveOrientation = orientation;
                return;
            }

            this.moveOrientation = orientation;

            // Turn even during a swing: a quick tap has been released by the time the attack ends,
            // and isNextTooEntity(), nextTile() and targeting all read this.orientation. It doesn't
            // touch the swing, whose direction is part of the animation's name.
            this.setOrientation(orientation);

            if (this.fsm !== 'ATTACK') {
                this.idle(orientation);
                clearTimeout(this.attackInterval);
                if (!skipThrottleCheck && this.rejectMove()) {
                    // (only moveThrottle can have rejected it here)
                    this.retryHeldMove(orientation);
                    return;
                }

                this.startKeyMovement(orientation);
            }
        } else if (!state) {
            // KEY RELEASE
            // Clear the key state even while attacking: hit()'s completion callback looks at
            // moveOrientation to decide whether to walk on. The attack animation still runs to its
            // end.
            // Movement in progress must NOT stop here: stopKeyMove makes moveCharacter() stop it on
            // the next grid point. A plain `true` also cancels a direction change queued above.
            this.keyMove = false;
            this.stopKeyMove = true;
            this.moveOrientation = 0;
            clearTimeout(this.moveRetryTimeout);

            // A quick tap: the key is up before updatePlayerKeyMovement() started the movement, so
            // moveCharacter() will never stop it, but the walk animation and the "start" packet are
            // already out. The player hasn't left the grid point, so stop right away.
            if (!this.isMoving()) {
                this.forceStop();
            }
        }
    };

    player.resetMovementState = function () {
        this.keyMove = false;
        this.stopKeyMove = false;
        this.moveOrientation = 0;
        this.newDestination = null;
        this.path = null;
        this.step = 0;
        this.interrupted = false;
        if (this.movement) this.movement.stop();
    };

    // Observe used for zoning.
    player.canObserve = function () {
        if (typeof this.observeTimer === 'undefined')
            this.observeTimer = new Timer(4096);
        return this.observeTimer.tryUse();
    };

    player.startKeyMovement = function (orientation) {
        if (this.isDying || this.isDead) return;

        this.resetMovementState(); // clean old state
        this.setOrientation(orientation);

        this.keyMove = true;
        this.stopKeyMove = false;
        this.moveOrientation = orientation;

        this.walk(orientation);
        if (this.key_move_callback) this.key_move_callback(1);
        // The start packet has just gone out; hold the actual movement back by
        // G_MOVE_DELAY so it begins about when the server receives that packet
        // (updatermovement.js's updatePlayerKeyMovement() waits for this).
        this.moveStartAt = Date.now() + G_MOVE_DELAY;

        this.movement.stop(); // ensure clean
        clearTimeout(this.attackInterval);
    };
}
