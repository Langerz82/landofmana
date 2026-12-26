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

// Proximity queries over a map's entities: what is at or around a position or
// entity, and keeping new entities spaced apart. Mixed into MapEntities
// (map/mapentities.js).

import Utils from '../../shared/server/serverutils.js';
import Character from '../entity/character/character.js';
import Mob from '../entity/mob/mob.js';
import Player from '../entity/player/player.js';
import { G_TILESIZE, G_DEBUG } from '../core/constants.js';

export default class MapEntityQueries {
    isOffset(entity, entity2, extra, cameraHalfX, cameraHalfY) {
        extra = (extra || 0) * G_TILESIZE;
        cameraHalfX = (cameraHalfX || 32) * G_TILESIZE;
        cameraHalfY = (cameraHalfY || 32) * G_TILESIZE;

        const minX = Math.max(0, entity.x - cameraHalfX - extra);
        const minY = Math.max(0, entity.y - cameraHalfY - extra);
        const maxX = Math.min(
            this.map.width * G_TILESIZE,
            entity.x + cameraHalfX + extra
        );
        const maxY = Math.min(
            this.map.height * G_TILESIZE,
            entity.y + cameraHalfY + extra
        );

        return (
            entity2.y >= minY &&
            entity2.y <= maxY &&
            entity2.x >= minX &&
            entity2.x <= maxX
        );
    }
    getEntitiesByPosition(x, y) {
        const entities = [];
        this.forEachEntity(function (e) {
            if (e.x === x && e.y === y) entities.push(e);
        });
        return entities;
    }
    isCharacterAt(x, y) {
        return this.entitygrid[y][x] === 1;
    }
    isMobAt(x, y) {
        let result = false;
        this.forEachMob(function (mob) {
            const pos = mob.getLastPosition();
            if (x === pos[0] && y === pos[1]) result = true;
        });
        return result;
    }
    getEntitySpatialCount(entity, range, conditional) {
        return this.getEntityAroundSpatial(entity, range, conditional).length;
    }
    getEntityAroundSpatial(entity, range, conditional) {
        const r = range || 1;
        const gx = ~~(entity.x / G_TILESIZE);
        const gy = ~~(entity.y / G_TILESIZE);

        const entities = [];
        const def_conditional = function (e1, e2) {
            return e1 !== e2;
        };
        conditional = conditional || def_conditional;
        const group = this.getSpatialEntities([gx - r, gy - r, gx + r, gy + r]);
        for (const e2 of group) {
            if (conditional(entity, e2)) {
                entities.push(e2);
            }
        }
        return entities;
    }
    getEntityCount(group, e1, range, conditional) {
        return this.countEntityAround(group, e1, range, conditional);
    }
    countEntityAround(group, e1, range, conditional) {
        range *= G_TILESIZE;
        conditional =
            conditional ||
            function (e1, e2) {
                return e1 !== e2;
            };
        const compare = function (e1, e2) {
            return (
                Math.abs(e2.x - e1.x) <= range &&
                Math.abs(e2.y - e1.y) <= range &&
                conditional(e1, e2)
            );
        };
        let count = 0;
        if (Array.isArray(group)) {
            for (const e2 of group) {
                if (compare(e1, e2)) count++;
            }
        } else if (group instanceof Map) {
            for (const e2 of group.values()) {
                if (compare(e1, e2)) count++;
            }
        } else {
            Utils.forEach(group, function (e2) {
                if (compare(e1, e2)) count++;
            });
        }
        return count;
    }
    getEntityAround(group, e1, range, conditional) {
        range *= G_TILESIZE;
        const entities = [];
        conditional =
            conditional ||
            function (e1, e2) {
                return e1 !== e2;
            };
        const compare = function (e1, e2) {
            return (
                Math.abs(e2.x - e1.x) <= range &&
                Math.abs(e2.y - e1.y) <= range &&
                conditional(e1, e2)
            );
        };
        if (Array.isArray(group)) {
            for (const e2 of group) {
                if (compare(e1, e2)) entities.push(e2);
            }
        } else {
            if (group instanceof Map) {
                for (const e2 of group.values()) {
                    if (compare(e1, e2)) entities.push(e2);
                }
            } else {
                Utils.forEach(group, function (e2) {
                    if (compare(e1, e2)) entities.push(e2);
                });
            }
        }
        return entities;
    }
    getEntitiesAround(entity, range) {
        const x = ~~(entity.x / G_TILESIZE);
        const y = ~~(entity.y / G_TILESIZE);
        const r = range;
        const entities = this.getSpatialEntities([x - r, y - r, x + r, y + r]);
        return this.getEntityAround(entities, entity, r);
    }
    getCharactersAround(entity, range) {
        return this.getEntitiesAround(entity, range).filter(
            (e) => e !== entity && e instanceof Character
        );
    }
    getMobsAround(entity, range) {
        return this.getEntitiesAround(entity, range).filter(
            (e) => e instanceof Mob
        );
    }
    getPlayerAround(entity, range) {
        return this.getEntitiesAround(entity, range).filter(
            (e) => e instanceof Player
        );
    }
    getAroundCount(entities, entity, range) {
        return this.countEntityAround(entities, entity, range);
    }
    getEntityAroundCount(entity, range) {
        return this.getEntitiesAround(entity, range).length;
    }
    getPlayerAroundCount(entity, range) {
        return this.getPlayerAround(entity, range).length;
    }
    getPartyAround(entity, range) {
        if (!entity.party) return [];
        return this.getEntityAround(entity.party.players, entity, range);
    }
    spaceEntityRandomApart(dist, callback_func, entities, entity, threshold) {
        entities = entities || this.entities;
        threshold = threshold || 100;
        let pos = null;
        let count = 1;
        const param = entity && entity.collision ? entity.collision : null;
        let iter = 0;

        while (count > 0 && iter < threshold) {
            if (callback_func) {
                pos = callback_func(param);
                count = pos ? this.getAroundCount(entities, pos, dist) : 0;
            }
            iter++;
        }
        return pos;
    }
    isGridPositionEmpty(x, y) {
        if (G_DEBUG) console.info('isGridPositionEmpty: x=' + x + ',y=' + y);
        if (this.map.isColliding(x, y)) return false;

        const pos = { x: x, y: y };
        const entities = this.getEntitiesAround(pos, 1);
        if (entities.length === 0) return true;
        for (const entity of entities) {
            if (entity.isOverPosition(pos.x, pos.y)) return false;
        }
        return true;
    }
}
