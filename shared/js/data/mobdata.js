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

// The kinds of mobs, from shared/data/mobs.json.
import { ATTACK_INTERVAL } from '../constants.js';
import { IS_SERVER } from '../serverflag.js';

// What a kind's modifiers in mobs.json multiply. The server's count: the client
// gets a mob's level and health from it, and only keeps its own until then.
const serverBase = { attack: 3, hp: 150, xp: 10, reaction: 256, respawn: 30000 };
const clientBase = { attack: 4, hp: 200, xp: 30, reaction: 768, respawn: 60000 };

// Returns { Properties, Kinds }: the mobs by their name in the file, in lower
// case, and by kind.
export function buildMobData(mobs) {
    const base = IS_SERVER ? serverBase : clientBase;
    const Properties = {};
    const Kinds = {};

    for (const [key, value] of Object.entries(mobs)) {
        const mob = {
            key: key.toLowerCase(),
            name: value.name || key, // display name, e.g. "Death Knight"
            kind: value.kind,

            attack: (value.attackMod || 1) * base.attack,
            defense: (value.defenseMod || 1) * 3,
            hp: (value.hpMod || 1) * base.hp,
            xp: (value.xpMod || 1) * base.xp,

            minLevel: value.minLevel || 1,
            maxLevel: value.maxLevel || 99,

            aggroRange: value.aggroRange ? value.aggroRange + 1 : 4,
            attackRange: value.attackRange || 1,
            isAggressive: value.isAggressive === 1,

            // Attack cooldown (ms): players' own, times attackRateMod. The mob
            // AI only looks every 300ms (gameserver/js/world/worldserver.js), so
            // the attack comes at the first look after it.
            attackRate: (value.attackRateMod || 1) * ATTACK_INTERVAL,
            reactionDelay: (value.reactionMod || 1) * base.reaction,
            moveSpeed: value.moveSpeedMod
                ? ~~(300 + 200 * value.moveSpeedMod)
                : 500,

            respawn: (value.respawnMod || 1) * base.respawn,
            dropRate: value.dropRate ?? 1,
            spawnChance: value.spawnChance ?? 50,
            dropBonus: value.dropBonus || 0,
            drops: value.drops || null,

            // What each weapon type's damage is multiplied by.
            modDamage: { hammer: 1.0, axe: 1.0, sword: 1.0, bow: 0.9, ...value.modDamage }
        };

        if (IS_SERVER) {
            mob.attackMod = value.attackMod || 1;
            mob.defenseMod = value.defenseMod || 1;
            mob.attackRateMod = value.attackRateMod ? 1 / value.attackRateMod : 1;
            mob.hpMod = value.hpMod || 1;
            mob.ep = value.epMod ? value.epMod * 50 : 0;
        } else {
            mob.level = value.level || 0;
            mob.idleSpeed = (value.idleSpeedMod || 1) * 1000;
            mob.spriteName = value.spriteName;
        }

        Properties[mob.key] = mob;
        Kinds[mob.kind] = mob;
    }
    return { Properties, Kinds };
}
