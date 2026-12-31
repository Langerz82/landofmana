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

import BaseItemRoomStore from './baseitemroomstore.js';
import Messages from '../net/message.js';
import ItemData from '../data/itemdata.js';
import { ItemTypes } from '../core/common.js';
import { mixin } from '../../shared/js/mixin.js';
import EquipmentSlots, { WEAPON_SLOT } from '../../shared/js/items/equipmentslots.js';
import { itemSlots } from '../../shared/server/protocol/worlduser.js';

// Equipment extends BaseItemRoomStore for the owner-agnostic slot
// bookkeeping (rooms/_occupiedCount, hasItem*/hasRoom*, getEmptyIndex,
// takeOutItems, removeItemKind, toString/toStringJSON, ...), and layers its
// own owner-aware code on top in its own extended functions (_setItem
// below) rather than going through ItemRoomStore's owner+combineItem
// wiring (itemroomstore.js) -- equipment's fixed 5-slot layout doesn't
// stack/combine, and has its own equip-validation and notification needs.
class Equipment extends BaseItemRoomStore {
    constructor(owner, items) {
        super(itemSlots(2), items);
        this.owner = owner;
        this.weaponSlot = WEAPON_SLOT;
    }

    putItem(item) {
        return -1;
    }

    combineItem(item, item2) {
        return false;
    }

    checkItem(index, item) {
        if (!item) return true;

        const kind = item.itemKind;
        const data = ItemData.Kinds[kind];

        if (!ItemTypes.isEquipment(kind)) return false;

        if (
            index === 0 &&
            !(data.type === 'helm' && this.canEquip(item, data.level))
        )
            return false;
        if (
            index === 1 &&
            !(data.type === 'chest' && this.canEquip(item, data.level))
        )
            return false;
        if (
            index === 2 &&
            !(data.type === 'gloves' && this.canEquip(item, data.level))
        )
            return false;
        if (
            index === 3 &&
            !(data.type === 'boots' && this.canEquip(item, data.level))
        )
            return false;
        if (
            index === this.weaponSlot &&
            !(
                ItemTypes.isWeapon(kind) &&
                this.canEquip(item, ItemTypes.getWeaponLevel(kind))
            )
        )
            return false;

        return true;
    }

    setItem(index, item) {
        return this._setItem(index, item);
    }

    getItemTypeIndex(item) {
        return item ? ItemTypes.getEquipmentSlot(item.itemKind) : -1;
    }

    // Extends BaseItemRoomStore.setItem(): reuses its bounds-check/
    // checkItem()-gate/rooms-mutation/_occupiedCount bookkeeping via
    // `super.setItem(...)`, then layers on the equipment-specific "don't
    // re-set the same item that's already there" guard and the owner
    // notification (typeIndex hardcoded to 2, matching every other
    // equipment notification in this file) that BaseItemRoomStore itself
    // knows nothing about.
    _setItem(index, item) {
        if (item && this.rooms[index] === item) return false;

        const result = super.setItem(index, item);
        if (result === false) return false;

        this.owner.sendPlayer(new Messages.ItemSlot(2, [result]));
        return true;
    }

    canEquip(item, level) {
        const player = this.owner;

        if (level > player.level) {
            player.sendPlayer(
                new Messages.Notify('EQUIP', 'EQUIPMENT_LEVEL', [level])
            );
            return false;
        }

        return true;
    }

    // Wears an item. With no durability left it is only weak
    // (shared/js/entity/player/playercombat.js), unless its maximum, which each repair
    // lowers, is too low for another one: then it breaks. It is gone, and false is
    // returned.
    degradeItem(slot, adjustment) {
        const item = this.rooms[slot];
        if (!item) return;
        item.itemDurability -= adjustment;
        item.itemDurability = Math.max(0, item.itemDurability);
        if (item.itemDurability === 0 && !ItemTypes.canRepair(item)) {
            this.makeEmptyItem(slot);
            this.owner.sendPlayer(
                new Messages.Notify('CHAT', 'ITEM_BROKE', [ItemTypes.getName(item.itemKind)])
            );
            // Everyone near sees them without it.
            if (slot === this.weaponSlot) this.owner.broadcastSprites();
            return false;
        }
        this.owner.sendPlayer(new Messages.ItemSlot(2, [item]));
        return true;
    }

    addExperience(slot, adjustment) {
        const item = this.rooms[slot];
        if (!item) return;

        item.itemExperience += adjustment;
        const oldItemNumber = item.itemNumber;
        const newItemNumber = ItemTypes.getItemLevel(item.itemExperience);

        if (oldItemNumber < newItemNumber) {
            item.itemNumber++;
            this.owner.sendPlayer(new Messages.ItemLevelUp(slot, item));
        }

        item.slot = slot;
        this.owner.sendPlayer(new Messages.ItemSlot(2, [item]));
    }

    // (getWeapon() and forEachArmor() are mixed in below; forEachItem(), inherited,
    // includes the weapon: a death wears all of it)
}

mixin(Equipment, EquipmentSlots);

export default Equipment;
