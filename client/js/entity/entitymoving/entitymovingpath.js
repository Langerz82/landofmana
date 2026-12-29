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

// Movement: pathfinding, following a path, stopping, idling and walking. Added to
// EntityMoving.prototype by entitymoving.js.
import Timer from '../../timer.js';
import { MOVE_FRAME_MS, MOVE_SPEED_SCALE } from '../../../shared/js/transition.js';
import Types from '../../../shared/js/gametypes.js';
import log from '../../log.js';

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

    // Always asks the pathfinder, even mid-path: nextStep() calls this when the destination has
    // changed, and the old path leads somewhere else.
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
            try {
                throw new Error();
            } catch (e) {
                log.info(e.stack);
            }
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

    proto.followPath = function (path) {
        if (!path) return;
        this.path = path;
        this.step = 0;

        if (this.start_pathing_callback) {
            this.start_pathing_callback(path);
        }
    };

    proto.continueTo = function (x, y) {
        this.newDestination = { x: x, y: y };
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

        // 0 is a valid coordinate, so test for presence.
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
        this.freeze = false;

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
        }

        if (this.hasChangedItsPath()) {
            this.setPosition(this.x, this.y);

            x = this.newDestination.x;
            y = this.newDestination.y;
            path = this.requestPathfindingTo(x, y);

            this.newDestination = null;

            // followPath(null) does nothing, so without a route stop here - otherwise the entity
            // would walk out the rest of its old path.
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

    proto.isMoving = function () {
        return this.movement.inProgress;
    };

    proto.isMovingPath = function () {
        return this.path && this.path.length > 0;
    };

    proto.hasChangedItsPath = function () {
        return this.newDestination !== null;
    };

    proto.setPath = function (path) {
        this.path = path;
        this.step = 0;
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
}
