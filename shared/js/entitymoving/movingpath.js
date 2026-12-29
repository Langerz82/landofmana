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

// The movement of an entity: finding, following and stopping paths, and the
// callbacks around them. Mixed into EntityMoving on the gameserver and in the web
// client (js/entity/entitymoving.js of each), so these are methods of
// every moving entity and share its fields. Both walk a path with this same code.

import Transition, { MOVE_FRAME_MS, MOVE_SPEED_SCALE } from '../transition.js';
import Types from '../gametypes.js';

export default class MovingPath {
    // The fields of an entity that can move, for its constructor.
    initMoving() {
        this.moveSpeed = 100;
        this.setMoveRate(this.moveSpeed);

        this.step = 0;

        this.orientation = 2; // DOWN

        // Pathing
        this.movement = new Transition(this);
        this.path = null;
        this.newDestination = null;
        this.interrupted = false;

        this.freeze = false;
    }

    // ---- What the server or the client does differently

    // There is no onRequestPath() callback to find a path with.
    onNoPathfinder(x, y) {}

    // Whether something keeps it frozen, also after a stop.
    isHeldInPlace() {
        return false;
    }

    // It is going to the tile at (x, y), so no one else should; or not any more.
    _claimTile(x, y) {}

    _releaseTile() {}

    _claimPathEnd() {
        const last = this.getLastMove();
        if (last) this._claimTile(last[0], last[1]);
    }

    // ---- Paths

    moveTo_(x, y, callback) {
        return this._moveTo(x, y, callback);
    }

    _moveTo(x, y, callback) {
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
    }

    // Always asks the pathfinder, even mid-path: nextStep() calls this when the destination has
    // changed, and the old path leads somewhere else.
    requestPathfindingTo(x, y) {
        if (this.request_path_callback) {
            return this.request_path_callback(x, y);
        } else {
            this.onNoPathfinder(x, y);
            return null;
        }
    }

    onRequestPath(callback) {
        this.request_path_callback = callback;
    }

    onStartPathing(callback) {
        this.start_pathing_callback = callback;
    }

    onStopPathing(callback) {
        this.stop_pathing_callback = callback;
    }

    onAbortPathing(callback) {
        this.abort_pathing_callback = callback;
    }

    followPath(path) {
        if (!path) return;
        this.path = path;
        this.step = 0;
        this._claimPathEnd();

        if (this.start_pathing_callback) {
            this.start_pathing_callback(path);
        }
    }

    continueTo(x, y) {
        this.newDestination = { x: x, y: y };
        // The old path is kept until the next step re-paths; claim the new
        // target now so nobody else picks it in the meantime.
        this._claimTile(x, y);
    }

    /**
     *
     */
    go(x, y) {
        this.moveTo_(x, y);
    }

    /**
     * Makes the character follow another one.
     */
    follow(entity, min, max) {
        min = min || 1;
        max = max || 1;

        const spot = this.getClosestSpot(entity, min, max);

        // 0 is a valid coordinate, so test for presence.
        if (spot && spot.x != null && spot.y != null) {
            this.moveTo_(spot.x, spot.y);
            return true;
        }
        return false;
    }

    getLastMove() {
        if (!this.path) return null;
        const lastPath = this.path[this.path.length - 1];
        return lastPath;
    }

    // Where this entity will end up: a redirect (continueTo()) only stores the
    // new target in newDestination and keeps the old path until the next step
    // re-paths, so getLastMove() alone would still report the old tile.
    getDestination() {
        if (this.newDestination)
            return [this.newDestination.x, this.newDestination.y];
        return this.getLastMove();
    }

    idle(orientation) {
        this.setOrientation(orientation || this.orientation);
    }

    walk(orientation) {
        this.setOrientation(orientation || this.orientation);
    }

    forceStop() {
        this.stop();
    }

    _forceStop() {
        this.stop();
    }

    /**
     * Stops a moving character.
     */
    stop() {
        if (this.isMoving() && !this.isMovingPath()) {
            if (this.movestop_callback) this.movestop_callback();
        }

        this._stopPath();
        this.movement.stop();
        this.freeze = this.isHeldInPlace();

        // Always force idle when stopping (unless pathing)
        this.idle(this.orientation);
    }

    _stopPath() {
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
    }

    onMoveStop(callback) {
        this.movestop_callback = callback;
    }

    setMoveRate(rate) {
        this.moveSpeed = rate;
        // moveDelay = ms it takes to move 1 pixel, on a fixed 60 fps frame
        // (MOVE_FRAME_MS = 1000/60). moveSpeed / 1000 is frames per pixel, so
        // moveSpeed 500 -> 0.5 frames/px -> 8.33 ms/px, then divided by
        // MOVE_SPEED_SCALE (0.75 -> 11.11 ms/px). No rounding, no ticks.
        this.moveDelay =
            this.moveSpeed > 0
                ? ((this.moveSpeed / 1000) * MOVE_FRAME_MS) / MOVE_SPEED_SCALE
                : 0;
        if (this.movement) this.movement.setDelay(this.moveDelay);
    }

    updateMovement() {
        const p = this.path,
            i = this.step;

        if (!p || i > p.length - 1) return;

        const orientation = this.getOrientation([this.x, this.y], p[i]);
        this.setOrientation(orientation);
        this.walk(this.orientation);
    }

    nextStepPath() {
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
    }

    nextStep() {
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
    }

    isMoving() {
        return this.movement.inProgress;
    }

    isMovingPath() {
        return this.path && this.path.length > 0;
    }

    hasChangedItsPath() {
        return this.newDestination !== null;
    }

    setPath(path) {
        this.path = path;
        this.step = 0;
        this._claimPathEnd();
        this.orientation = this.getOrientationTo(path[1]);
    }

    movePath(path) {
        this.forceStop();
        this.setPosition(path[0][0], path[0][1]);
        this.setPath(path);
        this.walk();
    }

    move(time, orientation, state, x, y) {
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
    }
}
