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

import Messages from '../../net/message.js';
import { Types, ItemTypes } from '../../core/common.js';
import ItemRoom from '../../items/itemroom.js';
import Utils from '../../../shared/server/serverutils.js';

// Highest balance the userserver accepts on save (userserver/js/format.js
// playerGoldMax). Anything above it makes the whole player save fail.
export const GOLD_MAX = 999999999;

// How much too early a potion may arrive (ms). The clients start the same
// cooldown when they send one, so the next can be sent the moment it ends and
// get here a little sooner than the last one did.
const CONSUME_EARLY_MS = 500;

class PlayerItems {
    constructor(entity) {
        this.entity = entity;

        this.inventory = null;
        this.bank = null;
        this.equipment = null;
        this.itemStore = new Array(3);

        this.gold = new Array(2);

        // When the next consumable may be used (ms). None used yet: right away.
        this.consumeReadyAt = 0;
    }

    hasWeaponType(type) {
        if (type === 'any') return true;

        const weapon = this.equipment.getWeapon();
        if (!weapon) return false;

        if (type) {
            return this.getWeaponType() === type;
        }
        return ItemTypes.isHarvestWeapon(weapon.itemKind);
    }

    getWeapon() {
        return this.equipment.getWeapon();
    }

    // `!!` also covers undefined, which the client's equivalent can hold for a
    // slot never set; here empty slots are null.
    hasWeapon() {
        return !!this.getWeapon();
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

    // Takes away the item in a slot that is sold, listed or dropped. A weapon was in
    // the player's hand, so everyone around sees them without it.
    removeSlot(type, index) {
        this.itemStore[type].makeEmptyItem(index);
        if (type === 2 && index === this.equipment.weaponSlot)
            this.entity.broadcastSprites();
    }

    handleStoreEmpty(slot, item) {
        const entity = this.entity;

        if (!item) return;

        const kind = item.itemKind;
        const store = this.itemStore[slot[0]];
        const index = slot[1];
        let count = slot[2];

        const itemRoom = store.rooms[slot[1]];
        const newItemRoom = Object.assign(new ItemRoom(), itemRoom);
        item = entity.map.entities.createItem(newItemRoom, entity.x, entity.y);
        if (!Number.isFinite(count)) count = 1;
        count = Utils.clamp(1, itemRoom.itemNumber, count);

        if (!ItemTypes.isEquippable(kind)) {
            item.room.itemNumber = count;
            store.takeOutItems(index, count);
        } else {
            this.removeSlot(slot[0], index);
        }

        entity.map.entities.sendNeighbours(entity, item.spawn());
        entity.knownIds.push(item.id);
        entity.world.loot.handleItemDespawn(item);
    }

    swapItem(slot, slot2) {
        const entity = this.entity;

        const store1 = this.itemStore[slot[0]];
        const store2 = this.itemStore[slot2[0]];
        // store.rooms is a fixed-length array (items/itemroomstore.js,
        // items/equipment.js), indexed by the real numeric slot -- plain
        // bracket access is correct and fastest here.
        const rs1 = store1.rooms[slot[1]];
        if (!rs1) return;

        // if equipment and item is equipment set the correct index.
        if (slot2[0] === 2 && rs1) {
            slot2[1] = store2.getItemTypeIndex(rs1);
        }

        let rs2 = null;
        if (slot2[1] >= 0) rs2 = store2.rooms[slot2[1]];

        if (rs1 === rs2) return;

        // Part of a stack, onto a stack of the same or to any free slot.
        const count = slot[2];
        if (
            count > 0 &&
            count < rs1.itemNumber &&
            ItemTypes.isStackedItem(rs1.itemKind) &&
            slot2[0] !== 2 &&
            (rs2 || slot2[1] < 0)
        ) {
            let moved = count;
            if (rs2) {
                if (rs2.itemKind !== rs1.itemKind) return;
                moved = Math.min(count, store2.maxStack - rs2.itemNumber);
                if (moved <= 0) return;
                rs2.itemNumber += moved;
                store2.setItem(slot2[1], rs2);
            } else {
                const part = Object.assign(new ItemRoom(), rs1);
                part.itemNumber = count;
                if (store2.putItem(part) === -1) return;
            }
            rs1.itemNumber -= moved;
            store1.setItem(slot[1], rs1);
            return;
        }

        const splitItem = function (slot, slot2, rs1) {
            if (
                slot[2] > 0 &&
                slot[2] < rs1.itemNumber &&
                ItemTypes.isStackedItem(rs1.itemKind)
            ) {
                rs1.itemNumber -= slot[2];
                store1.setItem(slot[1], rs1);
                const rs2 = Object.assign(new ItemRoom(), rs1);
                rs2.itemNumber = slot[2];
                store2.setItem(slot2[1], rs2);
                return true;
            }
            return false;
        };

        if (rs2) {
            if (!store2.combineItem(rs1, rs2, store1)) {
                if (
                    store2.checkItem(slot2[1], rs1) &&
                    store1.checkItem(slot[1], rs2)
                ) {
                    store2.setItem(slot2[1], rs1);
                    store1.setItem(slot[1], rs2);
                }
            }
        } else if (slot2[1] >= 0) {
            if (!splitItem(slot, slot2, rs1)) {
                if (store2.setItem(slot2[1], rs1))
                    store1.setItem(slot[1], null);
            }
        } else {
            if (store2.putItem(rs1) !== -1) store1.setItem(slot[1], null);
        }

        if (
            (slot && slot[0] === 2 && slot[1] === 4) ||
            (slot2 && slot2[0] === 2 && slot2[1] === 4)
        ) {
            entity.broadcastSprites();
        }
    }

    /* ITEM STORE FUNCTIONS */
    getStoredItem(type, slot, count) {

        const store = this.itemStore[type];
        if (!store) return null;

        if (slot < 0 || slot >= store.maxNumber) return null;

        let item = store.rooms[slot];
        if (!item) return;

        return item;
    }

    // Adds gold (negative: takes it) and tells the player. Returns false, having
    // done nothing, if they don't have that much.
    modifyGold(gold, type) {
        const change = this.addGold(gold, type);
        if (change === null) return false;
        this.sendGoldChange(change);
        return true;
    }

    // The same without telling them (packets/trade.js does, once the trade is
    // done). Returns the change made, which is less than asked at the most gold
    // a player can have, or null if refused.
    addGold(gold, type = 0) {
        const entity = this.entity;

        gold = parseInt(gold);
        if (!Number.isFinite(gold)) return null;
        if (this.gold[type] + gold < 0) return null;

        if (this.gold[type] + gold > GOLD_MAX) {
            console.warn(
                'modifyGold: ' + entity.name + ' gold[' + type + '] clamped at ' + GOLD_MAX +
                    ' (' + (this.gold[type] + gold - GOLD_MAX) + ' over).'
            );
            gold = GOLD_MAX - this.gold[type];
        }

        this.gold[type] += gold;
        return gold;
    }

    // Gold the player has earned: what no longer fits in the bag goes to their
    // bank, and what doesn't fit there either waits with the userserver until
    // they next log in with room for it.
    receiveGold(gold) {
        gold = parseInt(gold);
        if (!(gold > 0)) return;

        const inBag = Math.min(gold, GOLD_MAX - this.gold[0]);
        if (inBag > 0) this.modifyGold(inBag, 0);
        gold -= inBag;
        if (gold <= 0) return;

        const entity = this.entity;
        const inBank = Math.min(gold, GOLD_MAX - this.gold[1]);
        if (inBank > 0) {
            this.addGold(inBank, 1);
            entity.sendPlayer(new Messages.Gold(entity));
            entity.sendPlayer(new Messages.Notify('CHAT', 'GOLD_TO_BANK', [inBank]));
        }
        gold -= inBank;
        if (gold <= 0) return;
        entity.world.userServer.sendPlayerGold(entity.name, gold);
        entity.sendPlayer(new Messages.Notify('CHAT', 'GOLD_KEPT', [gold]));
    }

    sendGoldChange(change) {
        const entity = this.entity;
        entity.sendPlayer(new Messages.Gold(entity));
        if (change > 0)
            entity.sendPlayer(new Messages.Notify('CHAT', 'GOLD_ADDED', [change]));
        else if (change < 0)
            entity.sendPlayer(new Messages.Notify('CHAT', 'GOLD_REMOVED', [-change]));
    }

    modifyGems(diff) {
        const entity = this.entity;

        diff = parseInt(diff);
        if (entity.user.gems + diff < 0) {
            entity.connection.send(
                new Messages.Notify('SHOP', 'SHOP_NOGEMS').serialize()
            );
            return false;
        }
        entity.user.gems += diff;
        entity.connection.send(new Messages.Gold(entity).serialize());
        return true;
    }

    // The player's client counts a consumable as used when it asks to use it:
    // refused, it's told what the slot really holds.
    resendSlot(type, index) {
        const item = this.itemStore[type].rooms[index];
        this.entity.sendPlayer(
            new Messages.ItemSlot(type, [item || { slot: index, itemKind: -1 }])
        );
    }

    handleInventoryEat(item, slot) {
        const entity = this.entity;

        if (!item) return;

        const kind = item.itemKind;
        const itemData = ItemTypes.KindData[kind];

        const healthMod =
            itemData.typemod === 'health' || itemData.typemod === 'healthpercent';
        const energyMod = itemData.typemod === 'energy';
        if (
            (healthMod && entity.hasFullHealth()) ||
            (energyMod && entity.hasFullEnergy())
        ) {
            entity.sendPlayer(
                new Messages.Notify('CHAT', healthMod ? 'HEALTH_FULL' : 'ENERGY_FULL')
            );
            this.resendSlot(0, slot);
            return;
        }
        const now = Date.now();
        if (now < this.consumeReadyAt - CONSUME_EARLY_MS) {
            this.resendSlot(0, slot);
            return;
        }
        // From when it was due, if it came early: coming early every time
        // doesn't make the cooldown any shorter.
        this.consumeReadyAt =
            Math.max(now, this.consumeReadyAt) + itemData.cooldown * 1000;

        let amount;

        if (itemData.typemod === 'health') {
            amount = itemData.modifier;
            if (!entity.hasFullHealth()) {
                entity.modHp(amount);
            }
        } else if (itemData.typemod === 'healthpercent') {
            amount = ~~((entity.stats.hpMax * itemData.modifier) / 100);
            if (!entity.hasFullHealth()) {
                entity.modHp(amount);
            }
        }
        if (itemData.typemod === 'energy') {
            amount = itemData.modifier;
            if (!entity.hasFullEnergy()) {
                entity.modEp(amount);
            }
        }

        this.inventory.takeOutItems(slot, 1);
    }
}

export default PlayerItems;
