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

import { mapBaseIndex } from '../map/mapgroup.js';
import Messages from '../message.js';
import Utils from '../utils.js';
import { G_TILESIZE } from '../constants.js';
import { log } from '../context.js';


class Entity {
    constructor(id, type, kind, x, y, map) {
        const self = this;

        this.type = type;
        this.id = id;
        this.kind = kind;
        this.map = map;
        this.mapIndex = map.index;
        // The map index an NPC's quests are keyed on (questid.js): the map's
        // base index (100 for every part of map1), not its part's index, so
        // quest ids stay the same however the map is split (map/mapgroup.js).
        this.questMapIndex = mapBaseIndex(map.index);
        // A sprite to draw this one entity with instead of its kind's own
        // (the sprite the clients look up in the shared data). Set from a
        // map/entity area's spriteName; sent by Messages.Spawn.
        this.spriteOverride = null;

        // Position
        //this.setPosition(0, 0);

        // Modes
        this.isLoaded = false;
        this.visible = true;
        this.isFading = false;

        this.name = '';

        // Position
        this.setPosition(Number(x), Number(y));
        //this.x = ;
        //this.y = Number(y);

        this.orientation = 2;
    }

    setPosition(x, y) {
        //console.info("setPosition - x:"+x+",y:"+y);
        //try { throw new Error(); } catch (e) { console.info(e.stack); }
        this._setPosition(x, y);
    }

    _setPosition(x, y) {
        const ts = G_TILESIZE;

        this.x = x;
        this.y = y;

        const gx = ~~(x / ts);
        const gy = ~~(y / ts);

        this.gx = gx;
        this.gy = gy;

        // PERF/FIX: previously always called removeSpatial()+addSpatial()
        // here, unconditionally, on every position update -- see the
        // updateSpatial() comment in map/mapentities.js for why that both
        // wasted work on nearly every movement step and (via a related bug in
        // the old removeSpatial()) leaked stale duplicate entries into the
        // spatial grid whenever an entity crossed a cell boundary.
        // updateSpatial() only touches the spatial grid when this entity's
        // cell actually changes.
        this.map.entities.updateSpatial(this);
    }

    /*
    setPositionGrid(x, y) {
        var ts = G_TILESIZE;

        this.x = x;
        this.y = y;

        var gx = ~~(x / ts);
        var gy = ~~(y / ts);

        this.gx = gx;
        this.gy = gy;
    },
*/

    setPositionSpawn(x, y) {
        log.info('setPositionSpawn - x:' + x + 'y:' + y);

        this.setPosition(x, y);

        this.spawnGx = this.gx;
        this.spawnGy = this.gy;
    }

    ready(f) {
        this.ready_func = f;
    }

    onRemove(callback) {
        this.remove_callback = callback;
    }

    /**
     *
     */
    getDistanceToEntity(entity) {
        const distX = Math.abs(entity.x - this.x),
            distY = Math.abs(entity.y - this.y);

        return Math.max(distX, distY);
    }

    /**
     * Returns true if the entity is adjacent to the given one.
     * @returns {Boolean} Whether these two entities are adjacent.
     */
    isAdjacent(entity) {
        return !!entity && this.getDistanceToEntity(entity) <= 1;
    }

    /**
     *
     */
    isAdjacentNonDiagonal(entity) {
        return (
            this.isAdjacent(entity) &&
            !(this.x !== entity.x && this.y !== entity.y)
        );
    }

    isDiagonallyAdjacent(entity) {
        return this.isAdjacent(entity) && !this.isAdjacentNonDiagonal(entity);
    }

    forEachAdjacentNonDiagonalPosition(callback, dist) {
        dist = dist || 1;
        callback(this.x - dist, this.y, 3);
        callback(this.x, this.y - dist, 1);
        callback(this.x + dist, this.y, 4);
        callback(this.x, this.y + dist, 2);
    }

    getAdjacentTiles(min, max) {
        min = min || 0;
        max = max || G_TILESIZE;
        const x = this.x,
            y = this.y;

        const posArray = [];
        for (let i = min; i <= max; ++i) {
            posArray.push([x, y - i], [x, y + i], [x - i, y], [x + i, y]);
        }
        return posArray;
    }

    getTilePositionNextTo(orientation, dist) {
        orientation = orientation || this.orientation;
        dist = (dist || 1) * G_TILESIZE;

        const pos = [this.x, this.y];
        switch (orientation) {
            case 3:
                pos[0] -= dist;
                break;
            case 4:
                pos[0] += dist;
                break;
            case 1:
                pos[1] -= dist;
                break;
            case 2:
                pos[1] += dist;
                break;
        }
        return pos;
    }

    isWithinDist(x, y, dist) {
        dist = dist || G_TILESIZE;
        const rd = Utils.realDistance([this.x, this.y], [x, y]);
        return rd <= dist;
    }

    isWithinDistEntity(entity, dist) {
        return this.isWithinDist(entity.x, entity.y, dist);
    }

    isNextTooEntity(entity) {
        return this.isWithinDist(entity.x, entity.y, G_TILESIZE);
    }

    isNextTooTile(x, y) {
        const tileCenter = Utils.fixGridPosition(G_TILESIZE, x, y);
        return this.isWithinDist(tileCenter.x, tileCenter.y, G_TILESIZE);
    }

    isNextTooPosition(x, y) {
        return this.isWithinDist(x, y, G_TILESIZE);
    }

    isAdjacentEntity(entity, dist = G_TILESIZE) {
        const dx = Math.abs(this.x - entity.x);
        const dy = Math.abs(this.y - entity.y);
        return dx + dy <= dist;
    }

    isOverEntity(entity) {
        return this.isWithinDist(entity.x, entity.y, G_TILESIZE >> 1);
    }

    isOverPosition(x, y) {
        return this.isWithinDist(x, y, G_TILESIZE >> 1);
    }

    isOverlappingEntity(entity) {
        return this.isWithinDist(entity.x, entity.y, G_TILESIZE - 1);
    }

    isOverlapping(entities) {
        for (const entity of entities) {
            if (!entity || this === entity) continue;
            if (this.isOverlappingEntity(entity)) {
                return true;
            }
        }
        return false;
    }

    /* SERVER FUNCTIONS - START */

    _getBaseState() {
        return [
            parseInt(this.id, 10),
            parseInt(this.type),
            parseInt(this.kind),
            this.name,
            parseInt(this.map.index),
            parseInt(this.x),
            parseInt(this.y),
            parseInt(this.orientation || 0)
        ];
    }

    getState() {
        return this._getBaseState();
    }

    setRandomOrientation() {
        this.orientation = Utils.randomRangeInt(1, 4);
    }

    spawn() {
        return new Messages.Spawn(this);
    }

    despawn() {
        return new Messages.Despawn(this);
    }

    /* SERVER FUNCTIONS - END */

    clean() {}
}

export default Entity;
