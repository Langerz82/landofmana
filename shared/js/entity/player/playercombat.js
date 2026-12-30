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

// A player's damage, defense and crit ratings. The gameserver fights with them
// (js/entity/player/playercombat.js adds what a kill brings); the web client only
// shows them in the stats window (dialog/statdialog.js).
import Types from '../../gametypes.js';
import ItemTypes from '../../itemtypes.js';
import Utils from '../../utils.js';
import { IS_SERVER } from '../../serverflag.js';

export default class PlayerCombat {
    constructor(entity) {
        this.entity = entity;
    }

    // What active skill effects add to a stat (stats.mod -- Berserker, Shield...;
    // gameserver/js/entity/character/effectstats.js). The client isn't told.
    _mod(stat) {
        return IS_SERVER ? this.entity.stats.mod[stat] : 0;
    }

    // +/-10%: the server rolls a number in that range, the client shows it, as
    // [min, max].
    _spread(base) {
        const min = ~~(base * 0.9),
            max = ~~(base * 1.1);
        return IS_SERVER ? Utils.randomRangeInt(min, max) : [min, max];
    }

    // BALANCE: these four are tuned against MobCombat's
    // (gameserver/js/entity/mob/mobcombat.js) so that, with level-appropriate gear
    // and an even stat spread, a same-level mob dies in ~4-8 hits and takes ~9-12
    // hits to kill the player, at every level 1-50. Attack-heavy builds kill faster
    // but die faster; defense/health builds the reverse.
    //
    // Crit values are ratings, not percentages: Formulas.crit() uses
    // (25 + crit - critDef)/200, so ratings are kept close to level and stats/gear
    // only nudge them (~11-20% normal, ~30% for an all-luck build).
    baseCrit() {
        const entity = this.entity;

        const attack = entity.stats.attack + this._mod('attack');
        let chance = entity.level + entity.stats.luck / 4 + attack / 6;
        const item = entity.items.getWeapon();
        if (item) {
            chance +=
                ItemTypes.getData(item.itemKind).modifier / 10 +
                item.itemNumber / 2;
        }
        return ~~Utils.clamp(0, 500, chance);
    }

    baseCritDef() {
        const entity = this.entity;

        let gear = 0;
        // forEachArmor() skips the weapon slot (items/equipmentslots.js).
        entity.items.equipment.forEachArmor((id, item) => {
            gear +=
                ItemTypes.getData(item.itemKind).modifier / 10 +
                item.itemNumber / 2;
        });
        const chance =
            entity.level +
            entity.stats.luck / 4 +
            (entity.stats.defense + this._mod('defense')) / 6 +
            gear / 2;
        return ~~Utils.clamp(0, 500, chance);
    }

    baseDamage(defender) {
        const entity = this.entity;
        const level = entity.level;

        // Weapon: modifier + upgrades, scaled by durability (50%-100%).
        let weaponDmg = 0;
        const weapon = entity.items.getWeapon();
        if (weapon) {
            weaponDmg =
                ItemTypes.getData(weapon.itemKind).modifier * 2 +
                weapon.itemNumber * 3;
            weaponDmg *=
                (weapon.itemDurability / weapon.itemDurabilityMax) * 0.5 + 0.5;
        }

        const attack = entity.stats.attack + this._mod('attack');
        const statDmg = attack * 3 + entity.stats.luck;

        // Attack + weapon skill levels (1-50 each) add up to +50%. Was a
        // multiplicative (1+lvl/50)^2 (up to 4x) on top of a newbie
        // multiplier of up to 12x at level 1, which one-shot early mobs.
        const attackLvl = Types.getAttackLevel(entity.stats.exp.attack);
        const weaponLvl = entity.items.getWeaponLevel();
        const power = 1 + (attackLvl + weaponLvl) / 200;

        const base = (10 + level * 6 + weaponDmg + statDmg) * power;

        // Bonus damage from active skill effects (Explosive / Deadly Attack),
        // then what the weapon's type does to this kind of mob.
        const bonus = this._mod('damage');
        let mult = 1;
        if (defender && defender.type === Types.EntityTypes.MOB) {
            const type = entity.items.getWeaponType();
            if (type) mult = defender.data.modDamage[type];
        }
        const total = (dmg) => ~~((dmg + bonus) * mult);

        const dmg = this._spread(base);
        return IS_SERVER ? total(dmg) : dmg.map(total);
    }

    baseDamageDef(defender) {
        const entity = this.entity;

        // Armor: chest counts double. Scaled by durability (50%-100%).
        let armorDef = 0;
        entity.items.equipment.forEachArmor((id, item) => {
            const multi = id === 1 ? 2 : 1;
            const def =
                (ItemTypes.getData(item.itemKind).modifier + item.itemNumber) *
                multi;
            armorDef +=
                def *
                ((item.itemDurability / item.itemDurabilityMax) * 0.5 + 0.5);
        });

        const defense = entity.stats.defense + this._mod('defense');
        const statDef = defense * 2 + entity.stats.luck / 2;

        // Defense skill level (1-50) adds up to +25%.
        const defLvl = Types.getDefenseLevel(entity.stats.exp.defense);
        const power = 1 + defLvl / 200;

        return this._spread((entity.level * 2 + armorDef + statDef) * power);
    }
}
