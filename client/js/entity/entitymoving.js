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

// An entity that can move. How it does is in shared/js/entitymoving/, the same code
// as on the gameserver:
//   movingpath.js         finding and following paths
//   movingspatial.js      free spots, the next tile
//   movingorientation.js  which way it faces
// Here is what only the client does: animations, and looking things up in the game.
import Entity from './entity.js';
import { mixin } from '../../shared/js/mixin.js';
import MovingPath from '../../shared/js/entitymoving/movingpath.js';
import MovingSpatial from '../../shared/js/entitymoving/movingspatial.js';
import MovingOrientation from '../../shared/js/entitymoving/movingorientation.js';
import Types from '../../shared/js/gametypes.js';
import { G_TILESIZE } from '../constants.js';
import { game } from '../context.js';
import log from '../log.js';
import Utils from '../utils.js';

class SharedMoving extends Entity {}
mixin(SharedMoving, MovingPath, MovingSpatial, MovingOrientation);

export default class EntityMoving extends SharedMoving {
    constructor(id, type, mapIndex, kind, x, y) {
        super(id, type, mapIndex, kind, x, y);
        this.initMoving();
        this.walkSpeed = 150;
        this.idleSpeed = Utils.randomRangeInt(750, 1000);
    }

    // ---- Animations

    setMoveRate(rate) {
        super.setMoveRate(rate);
        this.walkSpeed = ~~(rate / 4);
    }

    idle(orientation) {
        super.idle(orientation);
        this.animate('idle', this.idleSpeed);
    }

    walk(orientation) {
        super.walk(orientation);
        this.animate('walk', this.walkSpeed);
    }

    // ---- The game around it

    onNoPathfinder(x, y) {
        log.info(this.id + " couldn't request pathfinding to " + x + ', ' + y);
        log.info('char x:' + this.x + ',y: ' + this.y);
        log.info(new Error().stack);
    }

    isColliding(x, y) {
        return game.currentMap.isColliding(x, y);
    }

    hasClearShot(x1, y1, x2, y2) {
        return game.currentMap.hasClearShot(x1, y1, x2, y2);
    }

    getEntitiesAroundPos(x, y, dist) {
        return game.getEntitiesAround(x, y, dist * G_TILESIZE);
    }

    // ---- Facing

    /**
     * Changes the character's orientation so that it is facing its target.
     */
    lookAt(x, y) {
        let o = this.getOrientationTo([x, y]);
        // On a perfect diagonal getOrientation() returns NONE. Either of the two directions toward
        // the target counts as facing it (isFacing() below): keep ours if it's one of them, else
        // turn sideways.
        if (!o && (x !== this.x || y !== this.y)) {
            const horiz =
                x > this.x ? Types.Orientations.RIGHT : Types.Orientations.LEFT;
            const vert =
                y > this.y ? Types.Orientations.DOWN : Types.Orientations.UP;
            o =
                this.orientation === horiz || this.orientation === vert
                    ? this.orientation
                    : horiz;
        }
        this.setOrientation(o);

        if (this.hasAnimation('idle')) this.idle(this.orientation);

        return this.orientation;
    }

    lookAtTile(x, y) {
        const tsh = G_TILESIZE >> 1;
        let pos = Utils.getGridPosition(x, y);
        pos = Utils.getPositionFromGrid(pos.gx, pos.gy);
        this.lookAt(pos.x + tsh, pos.y + tsh);
    }

    isInReach(x, y, o, r, rs) {
        o = o || this.orientation;
        const ts = G_TILESIZE;
        rs = rs || ts >> 1;
        r = r || ts + rs;

        let a = rs,
            b = rs;
        switch (o) {
            case Types.Orientations.UP:
            case Types.Orientations.DOWN:
                b = r;
                break;
            case Types.Orientations.LEFT:
            case Types.Orientations.RIGHT:
                a = r;
                break;
            case Types.Orientations.NONE:
                return false;
        }
        return Math.abs(this.x - x) <= a && Math.abs(this.y - y) <= b;
    }

    // ---- Stopping

    stopPath() {
        this._stopPath();
    }

    setFreeze(ms, callback) {
        const self = this;
        // A pending shorter freeze must not end this one early.
        clearTimeout(this.freeze_callback);
        if (ms <= 0) {
            self.freeze = false;
            return;
        }
        this.freeze = true;
        this.freeze_callback = setTimeout(function () {
            self.freeze = false;
            if (callback) callback(self);
        }, ms);
    }
}
