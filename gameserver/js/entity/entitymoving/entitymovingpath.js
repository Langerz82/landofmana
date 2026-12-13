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

// Mixin extracted from entitymoving.js: pathfinding/movement-state functions -- the file's
// original 'Movement Functions' BEGIN/END blocks (moveTo_/followPath/nextStep/movePath/
// stop/idle/walk and related state and callback registration). Installed directly onto
// EntityMoving.prototype via install*(...) call in entitymoving.js, not composed as a
// separate sub-object/standalone class, so every existing call site (`entity.moveTo_(...)`,
// `entity.stop()`, etc., throughout character.js/mob.js/player.js and the per-tick
// movement/AI update loops -- updater.js on both sides, plus mobai.js on the server)
// keeps working unchanged -- Character (and everything that extends it) inherits this
// exactly as if it were still written directly in the class body.
// NOTE: file renamed from entitymovingmovement.js to entitymovingpath.js (and
// installEntityMovingMovement -> installEntityMovingPath) to match the client's naming
// for this same split (client's entitymovingpath.js).
import Timer from '../../../shared/server/timer.js';
import { MOVE_FRAME_MS, MOVE_SPEED_SCALE } from '../../constants.js';
import { Types } from '../../common.js';
import Utils from '../../utils.js';
import { effectTotal } from '../character/effectstats.js';
import { log } from '../../context.js';

/* global game */

export function installEntityMovingPath(proto) {
    proto.moveTo_ = function (x, y, callback) {
        return this._moveTo(x, y, callback);
    };

    proto._moveTo = function (x, y, callback) {
        this.destination = {
            x: x,
            y: y
        };

        if (this.isMovingPath()) {
            this.continueTo(x, y);
        } else {
            const path = this.requestPathfindingTo(x, y);

            if (path) this.followPath(path);
        }
    };

    // FIX: the `Array.isArray(this.path) && this.path.length > 0` branch used
    // to short-circuit here and just hand back the *existing* `this.path`
    // unchanged, without ever calling the real pathfinder (request_path_callback
    // -> map/pathfindingservice.js's findPath()) -- for the requested `x, y`
    // or otherwise. There are exactly two callers of this method: _moveTo()'s
    // `else` branch below only reaches this function when `!this.isMovingPath()`,
    // i.e. `this.path` is already empty there, so that branch could never
    // actually fire from that call site. The other caller is nextStep()'s
    // `hasChangedItsPath()` redirect (this file, further down) -- the exact
    // mechanism mobrespawn.js's returnToSpawn() relies on via continueTo() to
    // redirect a mob that's *currently mid-chase-path* toward its spawn point
    // once its target dies. That's precisely when `this.path` is guaranteed
    // non-empty (it's still the old chase path), so this branch fired on
    // every single one of those redirects and handed back the stale chase
    // path -- computed to reach the target's last known position, not the
    // new destination -- instead of ever pathfinding to spawnX/spawnY. The
    // mob then kept walking (a restarted, from-step-0 replay of) that
    // no-longer-relevant route, whose waypoints/orientations were never
    // validated against this new leg of travel -- exactly what let
    // updater.js's charPath() land on a genuinely blocked tile (its own
    // isCollidingPoint() check firing on a "should be collision-free" path)
    // for RETURNING mobs after a player died. Always calling the real
    // pathfinder here means every redirect -- return-to-spawn or otherwise --
    // gets a fresh, collision-checked path to the actual requested
    // destination.
    proto.requestPathfindingTo = function (x, y) {
        if (this.request_path_callback) {
            return this.request_path_callback(x, y);
        } else {
            log.info(
                this.id + " couldn't request pathfinding to " + x + ', ' + y
            );
            log.info(
                'char x:' + this.x + ',y: ' + this.y + ', x:' + x + 'y: ' + y
            );
            // PERF/FIX: consolidated into Utils.captureStack() (utils.js) --
            // the throw/catch was unnecessary; `new Error().stack` alone
            // gives the same trace.
            log.info(Utils.captureStack());
            return null;
        }
    };

    proto.onRequestPath = function (callback) {
        this.request_path_callback = callback;
    };

    proto.onStartPathing = function (callback) {
        this.start_pathing_callback = callback;
    };

    proto.onStopPathing = function (callback) {
        this.stop_pathing_callback = callback;
    };

    proto.onAbortPathing = function (callback) {
        this.abort_pathing_callback = callback;
    };

    // Claimed tiles (map/mapentities.js claimTile): server only.
    proto._claimTile = function (x, y) {
        const me = this.map && this.map.entities;
        if (me && typeof me.claimTile === 'function') me.claimTile(this, x, y);
    };

    proto._releaseTile = function () {
        const me = this.map && this.map.entities;
        if (me && typeof me.releaseClaim === 'function') me.releaseClaim(this);
    };

    proto._claimPathEnd = function () {
        const last = this.getLastMove();
        if (last) this._claimTile(last[0], last[1]);
    };

    proto.followPath = function (path) {
        if (!path) return;
        this.path = path;
        this.step = 0;
        this._claimPathEnd();

        if (this.start_pathing_callback) {
            this.start_pathing_callback(path);
        }
    };

    proto.continueTo = function (x, y) {
        this.newDestination = { x: x, y: y };
        // The old path is kept until the next step re-paths; claim the new
        // target now so nobody else picks it in the meantime.
        this._claimTile(x, y);
    };

    /**
     *
     */
    proto.go = function (x, y) {
        this.moveTo_(x, y);
    };

    /**
     * Makes the character follow another one.
     */
    proto.follow = function (entity, min, max) {
        min = min || 1;
        max = max || 1;

        const spot = this.getClosestSpot(entity, min, max);

        // FIX: was `spot && spot.x && spot.y` -- a truthiness check treats a
        // legitimate spot at world-pixel x===0 or y===0 (the map's left/top
        // edge, a real value returned by getClosestSpot/getSpotsAroundFrom)
        // as "no spot found", same bug class already fixed for entity
        // registration in map/spatialindex.js's add() (see its FIX comment).
        // Here it made follow() spuriously return false for a legitimate
        // destination, so a mob/player next to the map's edge would fail to
        // start moving toward a target it should have been able to reach.
        // Checking for a real object plus non-null coordinates lets 0 through.
        if (spot && spot.x != null && spot.y != null) {
            this.moveTo_(spot.x, spot.y);
            return true;
        }
        return false;
    };

    proto.getLastMove = function () {
        if (!this.path) return null;
        const lastPath = this.path[this.path.length - 1];
        return lastPath;
    };

    // Where this entity will end up: a redirect (continueTo()) only stores the
    // new target in newDestination and keeps the old path until the next step
    // re-paths, so getLastMove() alone would still report the old tile.
    proto.getDestination = function () {
        if (this.newDestination)
            return [this.newDestination.x, this.newDestination.y];
        return this.getLastMove();
    };

    proto.idle = function (orientation) {
        this.setOrientation(orientation || this.orientation);
        if (typeof this.animate === 'function')
            this.animate('idle', this.idleSpeed);
    };

    proto.walk = function (orientation) {
        this.setOrientation(orientation || this.orientation);
        if (typeof this.animate === 'function')
            this.animate('walk', this.walkSpeed);
    };

    proto.forceStop = function () {
        this.stop();
    };

    proto._forceStop = function () {
        this.stop();
    };

    /**
     * Stops a moving character.
     */
    proto.stop = function () {
        if (this.isMoving() && !this.isMovingPath()) {
            if (this.movestop_callback) this.movestop_callback();
        }

        this._stopPath();
        this.movement.stop();
        // FIX: was `freeze = false`, which also released a Daze /
        // Thunderclap freeze whenever the entity was stopped. Only clear it
        // when no skill effect is holding the entity frozen.
        this.freeze = effectTotal(this, 'freeze') > 0;

        // Always force idle when stopping (unless pathing)
        if (typeof this.idle === 'function') {
            this.idle(this.orientation);
        }
    };

    proto.stopPath = function () {
        this._stopPath();
    };

    proto._stopPath = function () {
        if (!this.isMovingPath()) return;

        const lnode = this.getLastMove();
        this.interrupted = !(this.x === lnode[0] && this.y === lnode[1]);

        this.step = 0;
        const path = this.path;
        this.path = null;
        this.newDestination = null;
        this._releaseTile();

        this.movement.stop();

        if (this.interrupted && this.abort_pathing_callback) {
            this.abort_pathing_callback(path, this.x, this.y); // old path
        } else if (this.stop_pathing_callback) {
            this.stop_pathing_callback(this.x, this.y);
        }
    };

    proto.onMoveStop = function (callback) {
        this.movestop_callback = callback;
    };

    proto.onHasMoved = function (callback) {
        this.hasmoved_callback = callback;
    };

    proto.hasMoved = function () {
        this.setDirty();
        if (this.hasmoved_callback) {
            this.hasmoved_callback(this);
        }
    };

    proto.setMoveRate = function (rate) {
        this.moveSpeed = rate;
        this.walkSpeed = ~~(rate / 4);
        this.moveCooldown = new Timer(rate);
        // moveDelay = ms it takes to move 1 pixel, on a fixed 60 fps frame
        // (MOVE_FRAME_MS = 1000/60). moveSpeed / 1000 is frames per pixel, so
        // moveSpeed 500 -> 0.5 frames/px -> 8.33 ms/px, then divided by
        // MOVE_SPEED_SCALE (0.75 -> 11.11 ms/px). No rounding, no ticks.
        this.moveDelay =
            this.moveSpeed > 0
                ? ((this.moveSpeed / 1000) * MOVE_FRAME_MS) / MOVE_SPEED_SCALE
                : 0;
        if (this.movement) this.movement.setDelay(this.moveDelay);
    };

    // New function to make coding easier.
    proto.getPathIndex = function (step) {
        // FIX (carried over): was `if (!this.path === null || ...)` - operator precedence
        // bug (!this.path evaluated first, then compared to null) made the null-path check
        // effectively dead, and `this.path.length` would throw if this.path really were
        // null; fixed to `this.path === null`. No current callers exercise this path
        // (dead code either way), but fixed for correctness.
        if (this.path === null || this.path.length === 0) return null;
        if (step < 0 || step >= this.path.length) return null;
        return this.path[step];
    };

    proto.updateMovement = function () {
        const p = this.path,
            i = this.step;

        if (!p || i > p.length - 1) return;

        const orientation = this.getOrientation([this.x, this.y], p[i]);
        this.setOrientation(orientation);
        this.walk(this.orientation);
    };

    proto.nextStepPath = function () {
        if (this.step === 0) {
            this.step++;
            this.updateMovement();
        }

        if (this.step < this.path.length) {
            if (
                this.x === this.path[this.step][0] &&
                this.y === this.path[this.step][1]
            ) {
                this.step++;
                this.updateMovement();
                return true;
            }
        }
        return false;
    };

    proto.nextStep = function () {
        let stop = false,
            res = false,
            path,
            x,
            y;

        if (this.freeze) return false;

        if (!this.isMovingPath()) {
            this.interrupted = true;
            stop = true;
        }

        if (!stop) {
            res = this.nextStepPath();
            if (this.step >= this.path.length) {
                stop = true;
            }

            if (this.step_callback) {
                this.step_callback();
            }
        }

        if (this.hasChangedItsPath()) {
            this.setPosition(this.x, this.y);
            x = this.newDestination.x;
            y = this.newDestination.y;
            path = this.requestPathfindingTo(x, y);

            this.newDestination = null;

            // FIX: mirrors the client's identical fix (client's
            // entitymovingpath.js). followPath(null) is a silent no-op (see
            // its own `if (!path) return;` above) when requestPathfindingTo()
            // can't find a route to the new destination -- e.g.
            // mobrespawn.js's returnToSpawn() redirect failing to path back to
            // spawn -- this used to leave `this.path`/`this.step` exactly as
            // they were left by nextStepPath() above (a partially-consumed
            // *old* path toward a destination this entity is no longer trying
            // to reach), so the entity kept walking out the rest of a stale
            // route instead of stopping. Mirrors the `stop` branch below ("no
            // path to continue on" -> forceStop()) for the same situation
            // reached via a redirect instead of path completion/interruption.
            if (path) {
                this.followPath(path);
            } else {
                this.forceStop();
            }
            return true;
        }

        if (stop) {
            // Path is complete or has been interrupted
            this.forceStop();
            res = true;
        }
        return res;
    };

    proto.onBeforeMove = function (callback) {
        this.before_move_callback = callback;
    };

    proto.onBeforeStep = function (callback) {
        this.before_step_callback = callback;
    };

    proto.onStep = function (callback) {
        this.step_callback = callback;
    };

    proto.isMoving = function () {
        return this.movement.inProgress;
    };

    proto.isMovingPath = function () {
        return this.path && this.path.length > 0;
    };

    proto.hasNextStep = function () {
        return this.path && this.path.length - 1 > this.step;
    };

    proto.hasChangedItsPath = function () {
        return this.newDestination !== null;
    };

    proto.setPath = function (path) {
        this.path = path;
        this.step = 0;
        this._claimPathEnd();
        this.orientation = this.getOrientationTo(path[1]);
    };

    proto.movePath = function (path) {
        this.forceStop();
        this.setPosition(path[0][0], path[0][1]);
        this.setPath(path);
        this.walk();
    };

    proto.move = function (time, orientation, state, x, y) {
        this.setOrientation(orientation);
        if (state === 1 && orientation !== Types.Orientations.NONE) {
            this.forceStop();
            this.setPosition(x, y);
            this.walk(orientation);
        } else if (
            state === 0 ||
            state === 2 ||
            orientation === Types.Orientations.NONE
        ) {
            this.forceStop();
            this.setPosition(x, y);
        }
    };

    proto.canMove = function () {
        return !this.isDead && this.moveCooldown.isOver();
    };

    proto.getLastPosition = function () {
        if (this.path) {
            const lastMove = this.path[this.path.length - 1];
            return lastMove;
        }
        return [this.x, this.y];
    };
}
