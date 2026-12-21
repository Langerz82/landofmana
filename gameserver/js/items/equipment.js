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

// Equipment extends BaseItemRoomStore for the owner-agnostic slot
// bookkeeping (rooms/_occupiedCount, hasItem*/hasRoom*, getEmptyIndex,
// takeOutItems, removeItemKind, toString/toStringJSON, ...), and layers its
// own owner-aware code on top in its own extended functions (_setItem
// below) rather than going through ItemRoomStore's owner+combineItem
// wiring (itemroomstore.js) -- equipment's fixed 5-slot layout doesn't
// stack/combine, and has its own equip-validation and notification needs.
class Equipment extends BaseItemRoomStore {
    constructor(owner, number, items) {
        // Equipment always has exactly 5 slots regardless of what's passed
        // in -- matches the pre-refactor behavior, which hardcoded
        // `this.maxNumber = 5` here and ignored `number` entirely.
        super(5, items);
        this.owner = owner;
        this.weaponSlot = 4;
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
        if (item) {
            const kind = item.itemKind;
            const data = ItemData.Kinds[kind];
            if (data.type === 'helm') return 0;
            else if (data.type === 'chest') return 1;
            else if (data.type === 'gloves') return 2;
            else if (data.type === 'boots') return 3;
            else if (ItemTypes.isWeapon(kind)) return this.weaponSlot;
        }
        return -1;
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
        const kind = item.itemKind;

        if (level > player.level) {
            player.sendPlayer(
                new Messages.Notify('EQUIP', 'EQUIPMENT_LEVEL', [level])
            );
            return false;
        }

        return true;
    }

    degradeItem(slot, adjustment) {
        const item = this.rooms[slot];
        if (!item) return;
        item.itemDurability -= adjustment;
        item.itemDurability = Math.max(0, item.itemDurability);
        if (item.itemDurability === 0 && item.itemDurabilityMax <= 30) {
            this.makeEmptyItem(slot);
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

    getWeapon() {
        return this.rooms[this.weaponSlot];
    }

    getArmor() {
        return this.rooms[1];
    }

    // Iterates every equipped armor slot (everything except weaponSlot),
    // skipping empty slots before invoking the callback -- every current
    // caller (playercombat.js's baseCritDef/baseDamageDef, player.js's
    // armor-degrade loop) starts with an `if (item)`/`if (!item) return`
    // guard anyway, so filtering here just avoids a wasted callback call
    // per empty slot instead of changing what runs. `id` is the real array
    // index (rooms is a fixed-length array -- see BaseItemRoomStore's
    // constructor comment), not a lookup, so it's always correct even when
    // multiple slots are empty.
    forEachArmor(callback) {
        for (let id = 0; id < this.rooms.length; ++id) {
            const item = this.rooms[id];
            if (!item) continue;
            if (id === this.weaponSlot) continue;
            callback(id, this.rooms[id]);
        }
    }

    // NOTE: a death penalty should hit the whole loadout (unlike
    // forEachArmor() above, which deliberately excludes the weapon slot for
    // the defense/armor-degrade paths it backs). BaseItemRoomStore already
    // provides exactly that as forEachItem() (same iteration, no
    // weaponSlot exclusion), so it's inherited rather than redefined here.
}

export default Equipment;
