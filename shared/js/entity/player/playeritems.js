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

// What a player wears and carries, and the weapon in their hand. The gameserver's
// PlayerItems (js/entity/player/playeritems.js) adds the bank, gold and moving
// items; the web client uses this one as it is.
import Types from '../../gametypes.js';
import ItemTypes from '../../itemtypes.js';

export default class PlayerItems {
    constructor(entity) {
        this.entity = entity;

        this.inventory = null;
        this.equipment = null;
    }

    setItems(equipment, inventory) {
        this.equipment = equipment;
        this.inventory = inventory;
    }

    getWeapon() {
        return this.equipment.getWeapon();
    }

    getWeaponLevel() {
        const weapon = this.getWeapon();
        if (!weapon) return 0;
        const weaponData = ItemTypes.KindData[weapon.itemKind];
        return Types.getWeaponLevel(this.entity.stats.exp[weaponData.type]);
    }

    getWeaponType() {
        const weapon = this.getWeapon();
        if (!weapon) return null;
        return ItemTypes.getType(weapon.itemKind);
    }

    // Whether the weapon can harvest what needs a `type` ('axe', ...; 'any': also
    // bare hands). Without a type: whether it can harvest at all.
    hasWeaponType(type) {
        if (type === 'any') return true;

        const weapon = this.getWeapon();
        if (!weapon) return false;

        if (type) return this.getWeaponType() === type;
        return ItemTypes.isHarvestWeapon(weapon.itemKind);
    }
}
