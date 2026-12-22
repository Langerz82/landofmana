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

import Messages from '../net/message.js';
import { ItemTypes } from '../core/common.js';
import Utils from '../core/utils.js';
import { G_DEBUG } from '../core/constants.js';

// BaseItemRoomStore holds everything about a fixed-slot item store that is
// independent of who owns it: slot bookkeeping (`rooms`/`_occupiedCount`),
// lookups, and the raw slot mutator (`setItem`). It has no `this.owner` and
// implements no stack-combining (`combineItem`) -- both of those are
// "who does this store belong to" concerns, not "how are slots stored"
// ones, and live on whichever subclass actually has an owner. See
// itemroomstore.js's ItemRoomStore (Inventory/Bank) and equipment.js's
// Equipment for the two owner-aware subclasses, each of which extends the
// owner-agnostic pieces here with its own owner-notification code.
class BaseItemRoomStore {
    constructor(number, items) {
        this.number = number;

        this.typeIndex = 0;
        this.maxNumber = number || 30;
        this.maxStack = 100;
        this.fullMessage = new Messages.Notify('ITEMSTORE', 'ITEMSTORE_FULL');

        this.rooms = new Array(this.maxNumber).fill(null);
        if (G_DEBUG) console.info('number=' + number);

        if (items) {
            for (let i = 0; i < items.length; i++) {
                const slot = items[i].slot;
                if (slot < 0 || slot >= this.maxNumber) {
                    console.warn(
                        this.constructor.name +
                            ': dropping saved item with out-of-range slot ' +
                            slot +
                            ' (maxNumber=' +
                            this.maxNumber +
                            ')'
                    );
                    continue;
                }
                this.rooms[slot] = items[i];
            }
        }

        this._occupiedCount = this.rooms.filter(Boolean).length;
    }

    hasItem(itemKind) {
        return this.hasItems(itemKind, 1);
    }

    hasItems(itemKind, itemCount) {
        let a = 0;
        for (const item of this.rooms) {
            if (item && item.itemKind === itemKind) {
                a += item.itemNumber;
                if (a >= itemCount) return true;
            }
        }
        return false;
    }

    hasItemCount(itemKind) {
        let a = 0;
        for (const item of this.rooms) {
            if (item && item.itemKind === itemKind) {
                a += item.itemNumber;
            }
        }
        return a;
    }

    hasRoomCount() {
        return this.maxNumber - this._occupiedCount;
    }

    hasRoom() {
        return this._occupiedCount < this.maxNumber;
    }

    makeEmptyItem(index) {
        this.setItem(index, null);
    }

    // Backs getItemIndex() below -- scans for the first room
    // holding a matching itemKind and returns both its index and the item.
    // (getItemCount() below now delegates to hasItemCount() instead of this,
    // since "first match" was the wrong semantics for a count -- see its
    // own comment.)
    _findFirstByKind(itemKind) {
        for (let index = 0; index < this.rooms.length; index++) {
            const item = this.rooms[index];
            if (item && item.itemKind === itemKind) {
                return { index, item };
            }
        }
        return null;
    }

    getItemIndex(itemKind) {
        const found = this._findFirstByKind(itemKind);
        return found ? found.index : -1;
    }

    getItemCount(itemKind) {
        return this.hasItemCount(itemKind);
    }

    getEmptyIndex(start, end) {
        start = start || 0;
        end = end || this.maxNumber;
        for (let index = start; index < end; index++) {
            if (!this.rooms[index]) {
                return index;
            }
        }
        return -1;
    }

    // Only knows how to place an item into a free slot -- does not notify
    // anyone when the store is full, since "who gets notified" is an owner
    // concern. ItemRoomStore/Equipment's owner-aware variants (setItem/
    // _setItem/_putItem overrides) add that on top of this.
    _putItem(item) {
        const i = this.getEmptyIndex();
        if (i < 0) {
            return -1;
        }
        this.setItem(i, item);
        return i;
    }

    checkItem(index, item) {
        return item;
    }

    // The single place `this.rooms` is ever actually mutated (see
    // makeEmptyItem() and the constructor). Mutates `rooms`/
    // `_occupiedCount` and returns the item that ended up in the slot (the
    // `{slot, itemKind: -1}` placeholder when clearing it), or `false` if
    // the write was rejected (out of bounds, or checkItem() rejected it).
    // Deliberately does NOT notify an owner -- that's added on top by the
    // owner-aware subclasses (ItemRoomStore.setItem / Equipment._setItem),
    // which both call this via `super.setItem(...)` and use the returned
    // item to build their notification.
    setItem(index, item) {
        if (index < 0 || index >= this.maxNumber) return false;

        const wasOccupied = !!this.rooms[index];

        if (!item) {
            this.rooms[index] = null;
            item = { slot: index, itemKind: -1 };
        } else {
            if (!this.checkItem(index, item)) return false;

            this.rooms[index] = item;
            item.slot = index;
        }

        const isOccupied = !!this.rooms[index];
        if (isOccupied !== wasOccupied)
            this._occupiedCount += isOccupied ? 1 : -1;

        return item;
    }

    save() {}

    removeItemKind(kind, number) {
        if (!this.hasItems(kind, number)) return false;

        let j = number;
        for (let i = 0; i < this.rooms.length; i++) {
            let r = this.rooms[i];
            if (!r) continue;
            if (r.itemKind === kind) {
                if (r.itemNumber > j) {
                    r.itemNumber -= j;
                    this.setItem(i, r);
                    return true;
                } else {
                    j -= r.itemNumber;
                    r = null;
                }
                this.setItem(i, r);
                if (j <= 0) return true;
            }
        }
        return false;
    }

    takeOutItems(index, number) {
        let item = this.rooms[index];
        if (!item) return null;

        if (number > item.itemNumber) return null;

        if (ItemTypes.isEquippable(item.itemKind)) {
            this.setItem(index, null);
            return item;
        }

        item.itemNumber -= number;

        if (item.itemNumber === 0) item = null;

        this.setItem(index, item);
        return item;
    }

    // The slot of a random item, or -1 with none. FIX: randomRange() gives a
    // decimal, so with two or more items this returned undefined and a PvP
    // death threw instead of dropping one.
    getRandomItemNumber() {
        const itemNums = [];
        for (let i = 0; i < this.rooms.length; i++) {
            const item = this.rooms[i];
            if (item && item.itemKind > 0) itemNums.push(i);
        }
        const rand = Utils.randomRangeInt(0, itemNums.length - 1);
        return itemNums.length > 0 ? itemNums[rand] : -1;
    }

    forEachItem(callback) {
        for (let id = 0; id < this.rooms.length; ++id) {
            const item = this.rooms[id];
            if (!item) continue;
            callback(id, item);
        }
    }

    toString() {
        let itemString = '' + this.maxNumber + ',';

        for (const item of this.rooms) {
            if (!item) continue;
            itemString += item.toArray().join(',');
        }
        return itemString;
    }

    // Every item in the store as plain JSON objects -- the shape the
    // userserver saves (WU_SAVE_PLAYER_DATA).
    toItemList() {
        const items = [];
        for (const item of this.rooms) {
            if (!item) continue;
            const [slot, kind, count, durability, durabilityMax, experience] = item.toArray();
            items.push({ slot, kind, count, durability, durabilityMax, experience });
        }
        return items;
    }
}

export default BaseItemRoomStore;
