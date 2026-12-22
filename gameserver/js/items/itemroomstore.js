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
import { ItemTypes } from '../core/common.js';
import Player from '../entity/player/player.js';
import { G_DEBUG } from '../core/constants.js';

// ItemRoomStore is BaseItemRoomStore plus everything that depends on who
// owns the store: `this.owner` itself, notifying that owner when a slot
// changes or the store is full, and stack-combining (`combineItem`), whose
// overflow path also has to notify an owner. Inventory (inventory.js) and
// Bank (bank.js) extend this. Equipment (equipment.js) does NOT -- it has
// its own owner-notification wiring built directly on top of
// BaseItemRoomStore instead, since its slot semantics (fixed equipment
// slots, no stacking/combining) diverge too much from putItem()/
// combineItem() below to share them.
class ItemRoomStore extends BaseItemRoomStore {
    constructor(owner, number, items) {
        super(number, items);
        this.owner = owner;
    }

    // Extends BaseItemRoomStore.setItem(): reuses its slot mutation/
    // bookkeeping, then notifies the owner with whatever it actually wrote
    // (the item, or the `{slot, itemKind: -1}` placeholder for a clear).
    setItem(index, item) {
        const result = super.setItem(index, item);
        if (result === false) return false;

        this.owner.sendPlayer(new Messages.ItemSlot(this.typeIndex, [result]));
        return true;
    }

    // Extends BaseItemRoomStore._putItem(): adds the "store full" owner
    // notification base has no concept of.
    _putItem(item) {
        const i = super._putItem(item);
        if (i < 0) {
            if (this.owner instanceof Player)
                this.owner.sendPlayer(this.fullMessage);
        }
        return i;
    }

    putItem(item) {
        const prevSlot = item.slot;
        item.slot = -1;

        const kind = item.itemKind;
        const consume = ItemTypes.isConsumableItem(kind);
        const loot = ItemTypes.isLootItem(kind);
        const craft = ItemTypes.isCraftItem(kind);

        if (consume || loot || craft) {
            const hasEmpty = this.getEmptyIndex() >= 0;
            for (let i = 0; i < this.rooms.length; i++) {
                const room = this.rooms[i];
                if (
                    !hasEmpty &&
                    room &&
                    room.itemKind === item.itemKind &&
                    item.itemNumber > this.maxStack - room.itemNumber
                )
                    continue;
                if (this.combineItem(item, room)) return i;
            }
        }
        const i = this._putItem(item);
        if (i < 0) item.slot = prevSlot;
        return i;
    }

    combineItem(item, item2, sourceStore) {
        sourceStore = sourceStore || this;

        if (G_DEBUG) {
            console.info(JSON.stringify(item));
            console.info(JSON.stringify(item2));
        }

        if (!item || !item2) return false;
        // Moving a stack within its own store: it can't be added to itself.
        if (item === item2) return false;

        if (item.itemKind !== item2.itemKind) return false;

        if (
            ItemTypes.isEquippable(item.itemKind) ||
            ItemTypes.isEquippable(item2.itemKind)
        ) {
            return false;
        }

        if (item.itemNumber === this.maxStack) return false;
        if (item2.itemNumber === this.maxStack) return false;

        let res = false;
        let slot = item.slot;
        const slot2 = item2.slot;

        const maxStack = this.maxStack;
        if (item2.itemNumber < maxStack) {
            item2.itemNumber += item.itemNumber;
            if (item2.itemNumber > maxStack) {
                item.itemNumber = item2.itemNumber - maxStack;
                item2.itemNumber = Math.min(item2.itemNumber, maxStack);
                if (item.slot === -1) {
                    slot = sourceStore.getEmptyIndex();
                    if (slot < 0) {
                        if (sourceStore.owner instanceof Player)
                            sourceStore.owner.sendPlayer(
                                sourceStore.fullMessage
                            );
                        item = null;
                    }
                }
            } else {
                item = null;
            }
            res = true;
        }

        if (item2.itemNumber <= 0) {
            item2 = null;
        }

        // `item` belongs to sourceStore (may differ from `this`), `item2` always
        // belongs to `this` (the store this method was called on).
        sourceStore.setItem(slot, item);
        this.setItem(slot2, item2);
        return res;
    }
}

export default ItemRoomStore;
