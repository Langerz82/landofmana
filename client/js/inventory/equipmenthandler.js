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
import Items from '../data/items.js';
import { game } from '../context.js';
import ItemTypes from '../../shared/js/itemtypes.js';

export default class EquipmentHandler {
    constructor(game) {
        this.game = game;
        this.rooms = [];
        this.maxNumber = 5;
        this.scale = 3;
        this.weaponSlot = 4;

        // FIX: slot elements are looked up (and cached) lazily via
        // getJqEquipmentSlot() instead of eagerly here, since setEquipment()
        // can be called with an itemRooms array longer than maxNumber (see
        // clearItem() below) - caching only known-good indices up front
        // could leave a hole for out-of-range slots.
        this.jqEquipmentSlots = [];
    }

    getJqEquipmentSlot(slot) {
        if (!this.jqEquipmentSlots[slot]) {
            this.jqEquipmentSlots[slot] = $('#equipment' + slot);
        }
        return this.jqEquipmentSlots[slot];
    }

    clearItem(slot) {
        const jqEquipment = this.getJqEquipmentSlot(slot);
        jqEquipment.css({
            'background-image': 'none',
            'box-shadow': 'none'
        });
        jqEquipment.html('');
    }

    setEquipment(itemRooms) {
        for (let i = 0; i < itemRooms.length; ++i) {
            this.clearItem(i);
            const item = itemRooms[i];
            if (item.itemKind === -1) {
                this.rooms[item.slot] = null;

                if (item.slot === this.weaponSlot) game.player.setRange();

                continue;
            }
            if (item) {
                this.rooms[item.slot] = item;

                if (item.slot === this.weaponSlot) game.player.setRange();
            }
        }
        this.refreshEquipment();
    }

    refreshEquipment() {
        // Dumped from Char dialog.

        for (let i = 0; i < this.maxNumber; ++i) {
            const item = this.rooms[i];
            const jqEquipment = this.getJqEquipmentSlot(i);

            if (item && item.itemKind > 0 && item.itemKind < 1000) {
                item.name = ItemTypes.KindData[item.itemKind].name;
            }
            if (item) {
                // Note: jqShowItem()'s `size` param is left at its default (1)
                // here intentionally - passing game.renderer.guiScale
                // makes equipped-item icons render far too large.
                Items.jqShowItem(jqEquipment, item, jqEquipment);
            } else {
                this.clearItem(i);
            }
        }
    }

    equip(item, itemSlot) {
        const itemKind = item.itemKind;

        const equipSlot = ItemTypes.getEquipmentSlot(itemKind);
        // FIX: statDialog.update() used to run unconditionally, even when
        // the item isn't equippable (equipSlot === -1) and nothing was
        // actually sent/equipped. Only refresh the stat dialog when an
        // equip request was actually sent.
        if (equipSlot > -1) {
            game.client.sendItemSlot([1, 0, itemSlot, 0, 2, equipSlot]);
            game.statDialog.update();
        }
    }

    unequip(itemSlot) {
        game.client.sendItemSlot([1, 2, itemSlot, 0, 0, -1]);
        game.statDialog.update();
    }

    repairItem(type, itemSlot, item) {
        if (!item) return;

        if (!game.ready) return;

        const price = ItemTypes.getRepairPrice(item);
        if (price === 0) return; // (nothing to repair)
        if (!ItemTypes.canRepair(item)) {
            game.showNotification([
                'INVENTORY',
                'SHOP_TOO_WORN',
                ItemTypes.KindData[item.itemKind].name
            ]);
            return;
        }
        const strPrice = 'Cost ' + price + ' to Repair.';
        if (price > game.player.gold[0]) {
            game.showNotification(['SHOP', 'SHOP_NOGOLD']);
            return;
        }
        game.confirmDialog.confirm(strPrice, function (result) {
            if (result && game.inventoryDialog.isStillThere(type, itemSlot, item)) {
                game.client.sendStoreRepair(type, itemSlot);
            }
        });
    }

    enchantItem(type, itemSlot, item) {
        if (!item) return;

        if (!game.ready) return;

        const price = ItemTypes.getEnchantPrice(item);
        if (!(price > 0)) return; // (NaN: it can't be enchanted any higher)
        const strPrice = 'Cost ' + price + ' to Enchant.';
        if (price > game.player.gold[0]) {
            game.showNotification(['SHOP', 'SHOP_NOGOLD']);
            return;
        }
        game.confirmDialog.confirm(strPrice, function (result) {
            if (result && game.inventoryDialog.isStillThere(type, itemSlot, item)) {
                game.client.sendStoreEnchant(type, itemSlot);
            }
        });
    }

    useItem(type, item) {
        if (type === 2) {
            this.unequip(item.slot);
        } else {
            this.equip(item, item.slot);
        }
    }

    getWeapon() {
        if (!this.rooms) return null;

        return this.rooms[this.weaponSlot];
    }

    forEachArmor(callback) {
        // FIX: previously looked up the id via `this.rooms.indexOf(item)`
        // instead of using the real loop index. `rooms` routinely holds
        // multiple null/undefined (empty) slots, and indexOf() always
        // returns the *first* matching index -- so every empty slot after
        // the first got tagged with the wrong id (and the weapon-slot skip
        // could fail to trigger when the weapon slot itself was empty and
        // an earlier slot was also empty). Currently masked because the
        // only caller (playercombat.js baseDamageDef) skips falsy items,
        // but the id was wrong regardless. Use the actual index instead.
        for (let id = 0; id < this.rooms.length; ++id) {
            const item = this.rooms[id];
            if (!item) continue;
            if (id === this.weaponSlot) continue;
            callback(id, this.rooms[id]);
        }
    }
}
