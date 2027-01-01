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
// as in the web client:
//   movingpath.js         finding and following paths
//   movingspatial.js      free spots, the next tile
//   movingorientation.js  which way it faces
// Here is what only the server knows of: the map's own collisions and characters,
// claimed tiles, and effects that hold an entity in place.
import Entity from './entity.js';
import { mixin } from '../../shared/js/mixin.js';
import MovingPath from '../../shared/js/entitymoving/movingpath.js';
import MovingSpatial from '../../shared/js/entitymoving/movingspatial.js';
import MovingOrientation from '../../shared/js/entitymoving/movingorientation.js';
import Utils from '../../shared/server/serverutils.js';
import { G_TILESIZE } from '../core/constants.js';
import { log } from '../core/context.js';
import { effectTotal } from './character/effectstats.js';

class SharedMoving extends Entity {}
mixin(SharedMoving, MovingPath, MovingSpatial, MovingOrientation);

class EntityMoving extends SharedMoving {
    constructor(id, type, kind, x, y, map) {
        super(id, type, kind, x, y, map);
        this.initMoving();
    }

    onNoPathfinder(x, y) {
        log.debug(this.id + " couldn't request pathfinding to " + x + ', ' + y);
        log.debug('char x:' + this.x + ',y: ' + this.y);
        log.debug(Utils.captureStack());
    }

    isHeldInPlace() {
        return effectTotal(this, 'freeze') > 0;
    }

    isColliding(x, y) {
        return this.map.isColliding(x, y);
    }

    hasClearShot(x1, y1, x2, y2) {
        return this.map.hasClearShot(x1, y1, x2, y2);
    }

    getEntitiesAroundPos(x, y, dist) {
        return this.map.entities.getCharactersAround({ x: x, y: y }, dist);
    }

    // ---- Claimed tiles (map/mapentities.js claimTile)

    _claimTile(x, y) {
        const me = this.map && this.map.entities;
        if (me && typeof me.claimTile === 'function') me.claimTile(this, x, y);
    }

    _releaseTile() {
        const me = this.map && this.map.entities;
        if (me && typeof me.releaseClaim === 'function') me.releaseClaim(this);
    }

    isTileClaimed(x, y) {
        const me = this.map && this.map.entities;
        return !!(
            me &&
            typeof me.getTileClaim === 'function' &&
            me.getTileClaim(x, y, this)
        );
    }

    // True when another live character stands on the tile at pixel (x, y), or
    // has claimed it as its destination.
    isSpotTaken(x, y) {
        if (this.isTileClaimed(x, y)) return true;
        const ts = G_TILESIZE;
        const gx = ~~(x / ts),
            gy = ~~(y / ts);
        for (const e of this.getEntitiesAroundPos(x, y, 1)) {
            if (!e || e === this || e.isDead) continue;
            if (~~(e.x / ts) === gx && ~~(e.y / ts) === gy) return true;
        }
        return false;
    }
}

export default EntityMoving;
