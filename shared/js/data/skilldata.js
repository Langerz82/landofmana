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

// The skills, from shared/data/skills2.json; a skill's id is its place in the
// list.
import { IS_SERVER } from '../serverflag.js';

// `EffectType` is the side's own class for one effect of a skill: the server's
// applies it, the client's shows it.
export function buildSkills(skills, EffectType) {
    return skills.map((value) => {
        const skill = {
            skillType: value.skillType,
            targetType: value.targetType || 0,
            duration: value.duration || 0,
            durationPL: value.durationPL || 0,
            playerDurationMax: value.playerDurationMax || 0, // cast on a player; 0: no limit
            recharge: value.recharge ? value.recharge * 1000 : 0,
            aoe: value.aoe || 0,
            countTotal: value.countTotal || 0,
            effectTypes: value.effects.map(
                ([target, ...effect]) => new EffectType(target === 'target', ...effect)
            )
        };
        if (!IS_SERVER) {
            skill.name = value.name;
            skill.iconOffset = value.iconOffset;
            skill.detail = value.detail;
        }
        return skill;
    });
}
