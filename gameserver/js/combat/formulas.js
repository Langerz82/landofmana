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

import Utils from '../../shared/server/serverutils.js';
import { G_DEBUG } from '../core/constants.js';
import Mob from '../entity/mob/mob.js';
import Player from '../entity/player/player.js';

const Formulas = {};

Formulas.crit = function (attacker, defender) {
    const chance =
        Utils.randomRangeInt(0, 199) <
        Utils.clamp(
            5,
            195,
            ~~(25 + attacker.combat.baseCrit() - defender.combat.baseCritDef())
        );
    return chance;
};

Formulas.dmgAOE = function (attacker) {
    const dmg = ~~(attacker.combat.baseDamage() / 2);
    if (G_DEBUG) console.info('attacker baseDamage=' + dmg);

    if (attacker instanceof Player && dmg > 0) attacker.progression.incAttackExp(dmg);

    return dmg;
};

Formulas.dmg = function (attacker, defender) {
    const attacker_damage = attacker.combat.baseDamage(defender);
    const defender_defense = defender.combat.baseDamageDef(attacker);
    if (G_DEBUG) {
        console.info('attacker baseDamage=' + attacker_damage);
        console.info('defender baseDamageDef=' + defender_defense);
    }
    let dmg = ~~attacker_damage - ~~defender_defense;

    if (attacker instanceof Mob) dmg = ~~Math.pow(dmg, 0.9);

    dmg = Utils.clamp(1, 5000, dmg);

    if (attacker instanceof Player && dmg > 0) attacker.progression.incAttackExp(dmg);

    if (defender instanceof Player && dmg > 0) defender.progression.incDefenseExp(dmg);

    return ~~dmg;
};

export default Formulas;
