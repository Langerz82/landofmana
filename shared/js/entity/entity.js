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

// Anything on a map: where it is, and how far from something else. The base of
// js/entity/entity.js on the gameserver (its map, its messages) and in the web
// client (its sprites and animations).
import Utils from '../utils.js';
import { G_TILESIZE } from '../constants.js';
import { IS_SERVER } from '../serverflag.js';

export default class Entity {
    constructor(id, type, kind) {
        this.id = id;
        this.type = type;
        this.kind = kind;
        this.name = '';
        this.orientation = 2; // DOWN
    }

    setPosition(x, y) {
        this._setPosition(x, y);
    }

    _setPosition(x, y) {
        const ts = G_TILESIZE;

        this.x = x;
        this.y = y;

        this.gx = ~~(x / ts);
        this.gy = ~~(y / ts);

        if (IS_SERVER) this.map.entities.updateSpatial(this);
    }

    setPositionSpawn(x, y) {
        this.setPosition(x, y);

        this.spawnGx = this.gx;
        this.spawnGy = this.gy;
    }

    getDistanceToEntity(entity) {
        const distX = Math.abs(entity.x - this.x),
            distY = Math.abs(entity.y - this.y);

        return Math.max(distX, distY);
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
}
