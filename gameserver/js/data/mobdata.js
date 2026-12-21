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

import Mobs from '../../shared/data/mobs.json' with { type: 'json' };
import { ATTACK_INTERVAL } from '../core/constants.js';

const Properties = {};
const Kinds = {};
Object.entries(Mobs).forEach(function ([key, value]) {
    const mob = (Properties[key.toLowerCase()] = {
        key: key.toLowerCase(),
        kind: value.kind,

        attackMod: value.attackMod ? value.attackMod : 1,
        defenseMod: value.defenseMod ? value.defenseMod : 1,
        attackRateMod: value.attackRateMod ? 1 / value.attackRateMod : 1,
        hpMod: value.hpMod ? value.hpMod : 1,

        attack: value.attackMod ? value.attackMod * 3 : 3,

        defense: value.defenseMod ? value.defenseMod * 3 : 3,

        hp: value.hpMod ? value.hpMod * 150 : 150,
        ep: value.epMod ? value.epMod * 50 : 0,
        xp: value.xpMod ? value.xpMod * 10 : 10,

        //level: (value.level) ? value.level : 0,
        minLevel: value.minLevel ? value.minLevel : 1,
        maxLevel: value.maxLevel ? value.maxLevel : 99,

        aggroRange: value.aggroRange ? value.aggroRange + 1 : 4,
        attackRange: value.attackRange ? value.attackRange : 1,
        isAggressive: value.isAggressive === 1 ? true : false,

        // Attack cooldown (ms): 1000 x attackRateMod, the same as the clients'
        // mob data and players' 1000ms. The mob AI checks every 256ms
        // (worldserver.js), so a 1000ms cooldown attacks every 1024ms
        // (1500 -> 1536, 2000 -> 2048). Was 1500 x attackRateMod.
        attackRate: value.attackRateMod ? value.attackRateMod * ATTACK_INTERVAL  : ATTACK_INTERVAL,

        reactionDelay: value.reactionMod ? value.reactionMod * 256 : 256,
        moveSpeed: value.moveSpeedMod
            ? ~~(300 + 200 * value.moveSpeedMod)
            : 500,
        //tick: 1, //(value.moveSpeedMod) ? (value.moveSpeedMod*2) : 2,
        respawn: value.respawnMod ? value.respawnMod * 30000 : 30000,
        dropRate: value.dropRate === undefined ? 1 : value.dropRate,
        spawnChance:
            value.spawnChance === undefined ? 50 : value.spawnChance,

        dropBonus: value.dropBonus ? value.dropBonus : 0,
        drops: value.drops ? value.drops : null,
        modDamage: { hammer: 1.0, axe: 1.0, sword: 1.0, bow: 0.9 }
    });

    if (value.modDamage) Object.assign(mob.modDamage, value.modDamage);

    // Create a Kind map for fast retrieval.
    Kinds[value.kind] = mob;
});

const isMob = function (kind) {
    return Kinds[kind] ? true : false;
};

const forEachMobKind = function (callback) {
    for (const k in Kinds) {
        callback(Kinds[k][0], k);
    }
};

const getByLevelRange = function (min, max) {
    let levelRange = [];
    for (const k in Kinds) {
        const mobKind = Kinds[k];
        if (mobKind.level > 0 && mobKind.level >= min && mobKind.level <= max)
            levelRange.push(mobKind);
        else if (
            mobKind.minLevel > 0 &&
            mobKind.maxLevel > 0 &&
            ((min >= mobKind.minLevel && min <= mobKind.maxLevel) || //&&
                (max >= mobKind.minLevel && max <= mobKind.maxLevel))
        )
            levelRange.push(mobKind);
    }
    return levelRange;
};

export { Properties, Kinds, isMob, forEachMobKind, getByLevelRange };
export default { Properties, Kinds, isMob, forEachMobKind, getByLevelRange };
