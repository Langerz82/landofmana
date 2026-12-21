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

import EntityArea from './entityarea.js';
import Messages from '../net/message.js';
import Utils from '../core/utils.js';
import MobData from '../data/mobdata.js';
import { G_TILESIZE } from '../core/constants.js';

class MobArea extends EntityArea {
    constructor(
        map,
        id,
        nb,
        minLevel,
        maxLevel,
        x,
        y,
        width,
        height,
        include,
        elipse,
        excludeId,
        bonusDrop,
        kindWeight,
        levelWeight
    ) {
        super(map, id, x, y, width, height, elipse, excludeId);
        this.nb = nb;
        // Drop-rate multiplier for every mob spawned here (map "bonusDrop"
        // property; see MobRespawn.setDrops). Missing/invalid -> 1 (normal).
        this.bonusDrop = Number(bonusDrop) > 0 ? Number(bonusDrop) : 1;
        this.minLevel = minLevel;
        this.maxLevel = maxLevel;
        this.respawns = [];

        this.include = [];
        if (include) {
            if (Array.isArray(include)) this.include = include.slice();
            else if (typeof include === 'string' && include.indexOf(',') >= 0)
                this.include = include.split(',');
            else {
                this.include = [include];
            }
        }

        // kindWeight: how often each include kind spawns, in include order ("4,2,1" with include
        // "9,12,11": kind 9 four times and kind 12 twice as often as kind 11). levelWeight: how often each
        // level of minLevel..maxLevel is picked. Without kindWeight (or with the wrong number of values)
        // every include kind gets 1 -- include "1,2" -> kindWeight "1,1", an equal chance each; areas without
        // an include (kinds picked by level) use the kinds' own spawnChance (shared/data/mobs.json).
        // Without levelWeight (or with the wrong number of values) every level of the range gets 1 --
        // minLevel 10, maxLevel 12 -> levelWeight "1,1,1", each level equally often.
        const numbers = (v) => {
            if (v === undefined || v === null || v === '') return [];
            if (Array.isArray(v)) return v.map(Number);
            return String(v).split(',').map(Number).filter((n) => !Number.isNaN(n));
        };
        this.kindWeight = numbers(kindWeight);
        this.levelWeight = numbers(levelWeight);
        const levels = Math.max(1, this.maxLevel - this.minLevel + 1);
        if (this.levelWeight.length !== levels) {
            if (this.levelWeight.length > 0)
                console.warn(
                    `mobarea ${id}: levelWeight has ${this.levelWeight.length} values for levels ${this.minLevel}-${this.maxLevel} (expected ${levels}); using 1 for each.`
                );
            this.levelWeight = new Array(levels).fill(1);
        }

        this.setNumberOfEntities(this.nb);

    }

    addMobs() {
        this.mobs = [];

        this.kindWeights = new Map();
        if (Array.isArray(this.include) && this.include.length > 0) {
            let w = this.kindWeight;
            if (w.length !== this.include.length) {
                if (w.length > 0)
                    console.warn(
                        `mobarea ${this.id}: kindWeight has ${w.length} values for ${this.include.length} include kinds (${this.include.join(',')}); using 1 for each.`
                    );
                w = this.include.map(() => 1);
            }
            this.include.forEach((k, i) => {
                const m = MobData.Kinds[String(k).trim()];
                if (m) this.kindWeights.set(m.kind, w[i]);
            });
        }

        const included = Array.isArray(this.include)
            ? this.include
                  .map((i) => MobData.Kinds[String(i).trim()])
                  .filter((m) => m)
            : [];
        if (included.length > 0) {
            this.mobs = this.mobs.concat(included);
        } else {
            const levelMobs = MobData.getByLevelRange(
                this.minLevel,
                this.maxLevel
            );
            this.mobs = this.mobs.concat(levelMobs);
        }
    }

    spawnMobs() {
        for (let i = 0; i < this.nb; ++i) {
            this.addToArea(this._createRandomMobInsideArea());
        }
    }

    _createMob(kind) {
        const self = this;

        const pos = self.map.entities.spaceEntityRandomApart(
            2,
            self._getRandomPositionInsideArea.bind(self, 100),
            self.getNearbyEntities(2)
        );
        if (!pos) {
            console.warn('mobarea, _createMob: no position');
            return null;
        }

        const mob = self.map.entities.addMob(kind, pos.x, pos.y, this);

        return mob;
    }

    _createRandomMobInsideArea() {
        const randomMob = 0;

        if (!this.mobs || this.mobs.length === 0) return null;

        if (this.mobs.length === 1) {
            return this._createMob(this.mobs[0].kind);
        }
        let mobRatioTotal = 0;
        const l = this.mobs.length;
        if (l === 0) {
            console.warn('mobs length === 0 aborting create.');
            return null;
        }

        // an include kind's kindWeight (1 each by default); kinds picked by level: their own spawnChance (mobs.json)
        const chance = (m) =>
            this.kindWeights && this.kindWeights.has(m.kind) ? this.kindWeights.get(m.kind) : m.spawnChance;
        for (let i = 0; i < l; ++i) {
            mobRatioTotal += chance(this.mobs[i]);
        }
        if (!(mobRatioTotal > 0)) return null;     // every kind weighted 0

        let kind = 0;
        const randNum = Utils.randomInt(mobRatioTotal - 1);
        let r = randNum;
        let sc = 0;
        for (let i = 0; i < this.mobs.length; ++i) {
            sc = chance(this.mobs[i]);
            if (r < sc) {
                kind = this.mobs[i].kind;
                break;
            }
            r -= sc;
        }
        if (kind === 0) {
            console.info('this.mobs=' + JSON.stringify(this.mobs));
            console.warn('mob kind === 0 aborting create.');
            return null;
        }
        return this._createMob(kind);
    }

    // Picks a level in [min, max] (the intersection of a mob kind's own
    // level range and this area's level range -- see mob.js). If this area
    // has a valid `levelWeight` array, the pick is weighted per-level using it
    // (this.levelWeight[level - this.minLevel]); levels outside the array's
    // range, or with a non-positive weight, are excluded. Falls back to a
    // uniform pick across [min, max] when there's no usable weight data.
    getRandomLevel(min, max) {
        // levelWeight: 1 per level unless the area sets it (see the constructor)
        const lw = this.levelWeight;
        if (Array.isArray(lw) && lw.length > 0) {
            let total = 0;
            const levels = [];
            const weights = [];
            for (let lvl = min; lvl <= max; ++lvl) {
                const w = Number(lw[lvl - this.minLevel]);
                if (!(w > 0)) continue;
                levels.push(lvl);
                weights.push(w);
                total += w;
            }

            if (levels.length > 0) {
                // Same cumulative-weight pattern as the mob-kind selection
                // above: r uniform in [0, total-1], walk the running sum
                // and stop at the first weight that r falls under.
                let r = Utils.randomInt(total - 1);
                for (let i = 0; i < levels.length; ++i) {
                    if (r < weights[i]) return levels[i];
                    r -= weights[i];
                }
                return levels[levels.length - 1];
            }
        }

        return Utils.randomRangeInt(min, max);
    }

    isNextTooEntity(entity, dist) {
        dist = dist || G_TILESIZE;
        for (const en of this.entities) {
            if (
                Math.abs(entity.x - en.x) <= dist &&
                Math.abs(entity.y - en.y) <= dist
            )
                return true;
        }
        return false;
    }
}

export default MobArea;
