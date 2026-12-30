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

import '../../core/serverflag.js';
import SharedPlayerCombat from '../../../shared/js/entity/player/playercombat.js';
import Utils from '../../../shared/server/serverutils.js';
import { log } from '../../core/context.js';

// Damage, defense and crit ratings are the same code as the web client's stats
// window: shared/js/entity/player/playercombat.js.
class PlayerCombat extends SharedPlayerCombat {
    // What a kill brings and costs: XP, and wear and experience for the gear.
    onKillEntity(entity2, damage, dealt) {
        const entity = this.entity;
        damage = damage || 0;
        dealt = dealt || 0;

        const ratio = damage / entity2.stats.hpMax;

        let xp = ~~(entity2.getXP() * ratio);

        const diff = 10;
        const div = 1 / diff;
        const mod =
            1 +
            div +
            Utils.clamp(-diff, diff, entity2.level - entity.level) * div;
        xp = ~~(xp * mod);

        entity.progression.incExp(xp);
        entity.progression.incWeaponExp(xp);

        const weaponSlot = entity.items.equipment.weaponSlot;
        const armorDamage = Math.min(5, Math.ceil(dealt / 300));
        log.info('player - armorDamage:' + armorDamage);
        entity.items.equipment.forEachArmor((it, equippedItem) => {
            if (!equippedItem) return;
            if (armorDamage > 0) {
                if (entity.items.equipment.degradeItem(it, 1))
                    entity.items.equipment.addExperience(it, armorDamage);
            }
        });
        entity.armorDamage = 0;

        // Degrade weapon if over threshold.
        const weaponDamage = Math.min(5, Math.ceil(damage / 2000));
        if (weaponDamage > 0) {
            const kept = entity.items.equipment.degradeItem(weaponSlot, 1);
            if (kept) entity.items.equipment.addExperience(weaponSlot, weaponDamage);
            // It broke: everyone near sees them without it.
            else if (kept === false) entity.broadcastSprites();
        }
        entity.weaponDamage = 0;
    }

    dropGold() {
        const entity = this.entity;
        const level = entity.level;
        let count = Math.ceil(Math.random() * level * 5 + level);
        count = Math.min(count, entity.items.gold[0]);
        entity.items.modifyGold(-count);
        return count;
    }
}

export default PlayerCombat;
