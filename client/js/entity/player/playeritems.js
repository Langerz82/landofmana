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

import Types from '../../../shared/js/gametypes.js';
import ItemTypes from '../../../shared/js/itemtypes.js';

export default class PlayerItems {
    constructor(entity) {
        this.entity = entity;

        this.equipment = {};
        this.inventory = {};
    }

    setItems(equipment, inventory) {
        this.equipment = equipment;
        this.inventory = inventory;
    }

    getWeapon() {
        return this.equipment.getWeapon();
    }

    getWeaponLevel() {
        const entity = this.entity;

        const weapon = this.getWeapon();
        if (!weapon) return 0;
        const weaponData = ItemTypes.KindData[weapon.itemKind];
        return Types.getWeaponLevel(entity.stats.exp[weaponData.type]);
    }

    getWeaponType() {
        const weapon = this.getWeapon();
        if (!weapon) return null;
        return ItemTypes.getType(weapon.itemKind);
    }

    hasHarvestWeapon(type) {
        if (type === 'any') return true;

        const weapon = this.getWeapon();
        if (!weapon) return false;

        const weaponData = ItemTypes.KindData[weapon.itemKind];
        if (type) {
            return weaponData.type === type;
        }
        return ItemTypes.isHarvestWeapon(weapon.itemKind);
    }
}
