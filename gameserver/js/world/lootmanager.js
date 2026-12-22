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

import Item from '../entity/item.js';
import Mob from '../entity/mob/mob.js';
import Player from '../entity/player/player.js';
import Utils from '../core/utils.js';
import ItemRoom from '../items/itemroom.js';
import Messages from '../net/message.js';
import ItemData from '../data/itemdata.js';
import { ItemTypes } from '../core/common.js';
import { G_TILESIZE } from '../core/constants.js';

class LootManager {
    constructor(world) {
        this.world = world;
    }

    handleDropItem(entity, attacker) {
        const itemLoot = this.getLootItem(attacker, entity, 0);
        if (itemLoot && itemLoot instanceof Item) {
            console.info('LOOT ITEM SENT!');
            // FIX: a kill that dropped a quest item gave no gold.
            this.getGoldDrop(attacker, entity, 0);
            const pos = Utils.fixGridPosition(G_TILESIZE, entity.x, entity.y);
            itemLoot.x = pos.x;
            itemLoot.y = pos.y;
            this.handleItemDespawn(itemLoot);
            return;
        }

        const item = this.getDroppedOrStolenItem(attacker, entity, 0);
        if (item && item instanceof Item) {
            const pos = Utils.fixGridPosition(G_TILESIZE, entity.x, entity.y);
            item.x = pos.x;
            item.y = pos.y;
            this.handleItemDespawn(item);
            return;
        }
    }

    handleItemDespawn(item) {
        if (item) {
            item.handleDespawn({
                beforeBlinkDelay: 20000,
                blinkCallback: function () {
                },
                blinkingDuration: 10000,
                despawnCallback: function () {
                    item.map.entities.itemDespawn(item);
                }
            });
        }
    }

    // Picks one entry from a `{id: chance}` drops object, where each chance
    // is out of 1000 (getDrop() and getLootItem() below). Rolls 1-1000, then
    // walks the drops from rarest (smallest chance) to most common,
    // subtracting each one's chance from the roll; the first that takes it
    // to 0 or below is the drop. So every item keeps its full chance out of
    // 1000 -- the rarest first -- and when the chances add up to more than
    // 1000 (e.g. a mob area's bonusDrop multiplier), only the most common
    // items lose out, never the rare ones. (It used to walk the entries in
    // key order, so whatever happened to come last -- e.g. the crystal --
    // got cut.) Ties go by item id, so the order is always the same.
    // Returns the id (a string, as object keys are) or null for no drop.
    _pickWeighted(drops) {
        const entries = Object.keys(drops)
            .filter((id) => drops[id] > 0)
            .sort((a, b) => drops[a] - drops[b] || Number(a) - Number(b));
        let roll = Utils.randomRangeInt(1, 1000);
        for (const id of entries) {
            roll -= drops[id];
            if (roll <= 0) return id;
        }
        return null;
    }

    getLootItem(source, target, stolen) {

        if (!(target instanceof Mob)) return;

        const drops = target.questDrops;
        const itemId2 = this._pickWeighted(drops);

        if (itemId2) {
            const itemRoom = new ItemRoom([
                parseInt(itemId2),
                1,
                null,
                null,
                0
            ]);
            const lootItem = target.map.entities.createItem(
                itemRoom,
                target.x,
                target.y,
                1
            );
            lootItem.count = 1;
            lootItem.experience = 0;

            target.map.entities.sendNeighbours(target, lootItem.spawn());
            return target.map.entities.addItem(lootItem);
        }
        return null;
    }

    getPlayerDrop(source, target, stolen) {
        const itemIndex = target.items.inventory.getRandomItemNumber();
        if (itemIndex === -1) return;
        const item = target.items.inventory.rooms[itemIndex];
        let count = 1;
        if (ItemTypes.isConsumableItem(item.itemKind)) {
            count = Math.floor((Math.random() * target.level + 2) / 2);
            if (count > item.itemNumber) count = item.itemNumber;
        } else if (ItemTypes.isEquippable(item.itemKind)) {
            // On equipment itemNumber is the enchant level, not a count: a +20
            // sword used to drop as +1.
            count = item.itemNumber;
        }
        let item2;
        if (stolen) {
            item2 = Object.assign(new ItemRoom(), item);
            item2.itemNumber = count;
            source.sendPlayer(
                new Messages.Notify('CHAT', 'ITEM_ADDED', [
                    ItemData.Kinds[item.itemKind].name
                ])
            );
        } else {
            const droppedRoom = Object.assign(new ItemRoom(), item);
            droppedRoom.itemNumber = count;
            item2 = target.map.entities.createItem(
                droppedRoom,
                target.x,
                target.y
            );
            target.map.entities.sendNeighbours(target, item2.spawn());
        }
        target.items.inventory.takeOutItems(itemIndex, count);
        return item2;
    }

    getDrop(source, target, stolen) {
        if (target.droppedItem === true) return;

        target.droppedItem = true;

        const drops = target.drops;
        let itemId2 = this._pickWeighted(drops);

        if (!itemId2) return null;
        itemId2 = Number(itemId2);

        let itemRoom;
        if (ItemTypes.isEquippable(itemId2)) {
            const count = Utils.setEquipmentBonus(itemId2);
            itemRoom = new ItemRoom([itemId2, count, null, null]);
            itemRoom.itemExperience = ItemTypes.itemExpForLevel[count - 1];
        } else {
            itemRoom = new ItemRoom([itemId2, 1, null, null, 0]);
        }
        const item = target.map.entities.createItem(
            itemRoom,
            target.x,
            target.y,
            1
        );

        if (stolen) {
            if (source instanceof Player)
                source.sendPlayer(
                    new Messages.Notify('CHAT', 'ITEM_ADDED', [
                        ItemData.Kinds[item.itemKind].name
                    ])
                );
            return itemRoom;
        } else {
            if (target.data && target.data.dropBonus)
                item.count += target.data.dropBonus;

            target.map.entities.sendNeighbours(target, item.spawn());
            item.enemyDrop = true;
            return target.map.entities.addItem(item);
        }
    }

    getGoldDrop(source, target, stolen) {
        // No item drop gold.
        let count = target.dropGold();
        // EXPLOIT FIX: the level-difference bonus (up to x1.9) used to apply
        // to PvP kills too. A player's dropGold() takes the gold out of the
        // victim, so the killer received up to 90% more than the victim lost
        // -- killing an alt over and over minted gold from nothing. The
        // bonus now only applies to mob kills; PvP moves exactly what the
        // victim lost.
        if (source instanceof Player && !(target instanceof Player)) {
            let targetLevel = 0;
            targetLevel = target.level;
            const diff = targetLevel - source.level;
            const bonusLevel = Utils.clamp(0.1, 1.9, 1 + diff * 0.05);
            count *= bonusLevel;
            count = ~~count;
        }

        if (source instanceof Player) {
            source.items.modifyGold(count);
        }
    }

    getDroppedOrStolenItem(source, target, stolen) {
        if (source instanceof Player && target instanceof Player) {
            this.getGoldDrop(source, target, stolen);
            return this.getPlayerDrop(source, target, stolen);
        } else if (target instanceof Mob) {
            this.getGoldDrop(source, target, stolen);
            return this.getDrop(source, target, stolen);
        }
        return null;
    }
}

export default LootManager;
