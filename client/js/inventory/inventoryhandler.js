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

// Converted from AMD (define) + Class.extend to a native ES6 module/class.
import ItemLoot from '../data/itemlootdata.js';
import { game } from '../context.js';
import uiState from '../uistate.js';
import ItemTypes from '../../shared/js/itemtypes.js';

export default class InventoryHandler {
    constructor(dialog) {
        this.rooms = [];
        this.maxNumber = 30;
        this.scale = 3;
        this.dialog = dialog;
        dialog.handler = this;
    }

    setMaxNumber(maxNumber) {
        this.maxNumber = maxNumber;
    }

    initInventory(itemArray) {
        this.setInventory(itemArray);
    }

    setInventory(itemArray) {
        for (let item of itemArray) {
            const i = item.slot;
            if (item.itemKind === -1) {
                this.rooms[i] = null;
                this.dialog.makeEmptyInventory(i);
                continue;
            }

            this.rooms[i] = item;
            const kind = item.itemKind;
            if (kind >= 1000 && kind < 2000)
                item.name = ItemLoot[kind - 1000].name;
            else item.name = ItemTypes.KindData[kind].name;

            this.dialog.refreshInventory(i);
        }
    }

    getItemInventorySlotByKind(kind) {
        for (let i = 0; i < this.maxNumber; i++) {
            // FIX: missing var, was leaking an implicit global
            const item = this.rooms[i];
            if (item && kind === item.itemKind) return i;
        }
    }

    isInventoryFull() {
        // FIX: checked `item === null`, but a slot that's never been
        // touched since login is `undefined` (a hole in the array), not
        // `null` -- only slots explicitly emptied via a WC_ITEMSLOT update
        // get set to null (see setInventory() above). undefined !== null,
        // so untouched empty slots were wrongly counted as occupied,
        // making lightly-used inventories falsely report "full" (this
        // gates bank withdrawals in dialog/bankdialog.js). Every sibling
        // scan method in this file (hasItem, getItemInventorySlotByKind)
        // correctly uses a truthy check instead.
        for (let i = 0; i < this.maxNumber; ++i) {
            const item = this.rooms[i];
            if (!item) {
                return false;
            }
        }
        return true;
    }

    hasItem(kind, count) {
        for (let i = 0; i < this.maxNumber; i++) {
            // FIX: missing var, was leaking an implicit global
            const item = this.rooms[i];
            if (item && kind === item.itemKind && item.itemNumber >= count) {
                return true;
            }
        }
        return false;
    }

    getItemTotalCount(kind) {
        let total = 0;
        for (let i = 0; i < this.maxNumber; i++) {
            // FIX: missing var, was leaking an implicit global
            const item = this.rooms[i];
            if (item && kind === item.itemKind) {
                total += item.itemNumber;
            }
        }
        return total;
    }

    getItemByKind(kind) {
        for (let i = 0; i < this.maxNumber; i++) {
            // FIX: missing var, was leaking an implicit global
            const item = this.rooms[i];
            if (item && kind === item.itemKind) {
                item.slot = i;
                return item;
            }
        }
        return null;
    }

    hasItems(itemKind, itemCount) {
        let a = 0;
        for (let item of this.rooms) {
            if (item && item.itemKind === itemKind) {
                a += item.itemNumber;
                if (a >= itemCount) return true;
            }
        }
        return false;
    }

    decInventory(realslot) {
        const item = this.rooms[realslot];
        let count = item.itemNumber;
        if (--count <= 0) {
            this.rooms[realslot] = null;
        } else {
            item.itemNumber = count; // FIX: decremented count was never written back, so displayed stack counts didn't update on single-use decrements
        }
    }

    splitItem(type, slot) {
        if (!uiState.dragItem) return;

        const item2 = this.dialog.getItem(type, slot);
        const item = this.dialog.getItem(uiState.dragItem.type, uiState.dragItem.slot);
        if (!item) {
            return;
        }
        uiState.dragItem.type2 = type;
        uiState.dragItem.slot2 = slot;

        const count = item.itemNumber;
        if (
            (this.isStackitem(item) && !item2) ||
            (this.isStackitem(item, true) &&
                item2 &&
                this.isStackitem(item2, true))
        ) {
            const splitItem = uiState.dragItem;
            game.app.moveDialog.ask((n) => this.sendSplitItem(splitItem, n), { count });
        } else {
            this.moveItem(type, slot);
        }
    }

    dropItem(type, itemSlot) {
        const pos = game.getMouseGridPosition();
        const item = this.dialog.getItem(type, itemSlot);
        if (!item) return;

        const count = item.itemNumber;
        game.player.droppedX = pos.x;
        game.player.droppedY = pos.y;
        if (this.isStackitem(item)) {
            const dropItem = uiState.dragItem;
            game.app.moveDialog.ask((n) => this.sendDropItem(dropItem, n), { count });
        } else if (type === 2) {
            this.dialog.askWorn(itemSlot, item, 'ITEM_DROP_WORN', [], () =>
                game.client.sendItemSlot([2, 2, itemSlot, 1])
            );
        } else {
            game.client.sendItemSlot([2, 0, itemSlot, 1]);
        }
    }

    isStackitem(item, maxStack) {
        return (
            ItemTypes.isStackedItem(item.itemKind) &&
            item.itemNumber > 1 &&
            (!maxStack || (maxStack && item.itemNumber < 100))
        );
    }

    useItem(type, item) {
        const player = game.player;
        const kind = item.itemKind;
        if (ItemTypes.isConsumableItem(kind)) {
            // FIX: missing parens meant `|| (isConsumable && !isHealing)` short-circuited past the leading
            // `kind && coolTimeCallback === null` checks, so the cooldown gate was skipped entirely for
            // non-healing consumables (e.g. mana/buff potions); now the gate applies to both branches
            if (
                kind &&
                this.dialog.coolTimeCallback === null &&
                ((ItemTypes.isHealingItem(kind) &&
                    player.stats.hp < player.stats.hpMax &&
                    player.stats.hp > 0) ||
                    (ItemTypes.isConsumableItem(kind) &&
                        !ItemTypes.isHealingItem(kind)))
            ) {
                this.decInventory(item.slot);
                this.dialog.funcCooldownExec(item);
                game.client.sendItemSlot([0, 0, item.slot, 1]);
                game.audioManager.playSound('heal');
                game.shortcuts.refresh();
                return true;
            }
        } else if (ItemTypes.isEquippable(kind)) {
            game.equipment.useItem(type, item);
            return true;
        }
        return false;
    }

    // "/autopotion <percent>": drinks the first healing potion in the bag when
    // health is below that percentage (called every frame by the updater, as
    // the Godot client's item_actions.gd check_auto_potion()).
    checkAutoPotion() {
        const player = game.player;
        if (!(game.useAutoPotion > 0) || !player || player.isDying || player.isDead) return;
        const { hp, hpMax } = player.stats;
        if (!(hp > 0) || (hp * 100) / hpMax >= game.useAutoPotion) return;
        const slot = this.rooms.findIndex((item) => item && ItemTypes.isHealingItem(item.itemKind));
        if (slot >= 0) this.useItem(0, Object.assign(this.rooms[slot], { slot }));
    }

    moveItem(type, slot, start) {
        uiState.dragItem = this._moveItem(uiState.dragItem, type, slot, start);
    }

    _moveItem(obj, type, slot, start) {
        start = start || false;

        if (start && obj === null) {
            return {
                action: 1,
                type: type,
                slot: slot,
                item: this.dialog.getItem(type, slot)
            };
        }

        if (!start && obj !== null) {
            const action = obj.action || 1;
            game.client.sendItemSlot([
                action,
                obj.type,
                obj.slot,
                obj.item.itemNumber,
                type,
                slot
            ]);
            obj = null;
        }
        return null;
    }

    sendSplitItem(splitItem, count) {
        let item = splitItem.item;
        if (count > item.itemNumber) count = item.itemNumber;
        // FIX: this used to overwrite item.itemNumber with `count` (so
        // _moveItem()'s outgoing packet carries the split amount, not the
        // full stack -- see _moveItem() above, which reads obj.item.itemNumber
        // to build that packet), then afterward did `item.itemNumber -=
        // count`, which always landed on 0 regardless of the original stack
        // size. `item` is the live object referenced by
        // game.inventory.rooms[slot] (InventoryDialog.getItem() returns it
        // directly, no clone), so this corrupted the source stack's
        // client-side count to 0 until the next server broadcast overwrote
        // it. Capture the real original count first so the remainder is
        // `originalCount - count`, matching the correct sibling
        // sendDropItem() below.
        const originalCount = item.itemNumber;
        item.itemNumber = count;

        splitItem = this._moveItem(splitItem, splitItem.type2, splitItem.slot2);

        item.itemNumber = originalCount - count;
        if (item.itemNumber === 0) {
            item = null;
        }
    }

    sendDropItem(dropItem, count) {
        let item = dropItem.item;
        if (count <= 0) return;
        if (count > item.itemNumber) count = item.itemNumber;

        game.client.sendItemSlot([2, dropItem.type, dropItem.slot, count]);

        item.itemNumber -= count;
        if (item.itemNumber === 0) {
            item = null;
        }
    }
}
