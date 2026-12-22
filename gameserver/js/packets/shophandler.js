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
import ItemData from '../data/itemdata.js';
import { ItemTypes } from '../core/common.js';
import ItemRoom from '../items/itemroom.js';
import { isNearServiceNpc } from './servicenpc.js';

class ShopHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.world = this.ph.world;
        this.auction = this.world.auction;
        this.userHandler = this.world.userHandler;
        this.player = this.ph.player;
    }

    // Returns false (after telling the player SHOP_NOGOLD) if they can't
    // afford `price`.
    _requireGold(price) {
        const p = this.player;
        // EXPLOIT FIX: a NaN price (getEnchantPrice() returns NaN at the
        // enchant cap) passed `gold < NaN` (always false) as "affordable".
        if (!Number.isFinite(price) || price <= 0) return false;
        if (p.items.gold[0] < price) {
            p.sendPlayer(new Messages.Notify('SHOP', 'SHOP_NOGOLD'));
            return false;
        }
        return true;
    }

    _isListingCurrent(index, auction) {
        const view = this.player.auctionView;
        return !!view && view.get(index) === auction;
    }

    _sendListingChanged(auction, type) {
        const p = this.player;
        const data = auction.item ? ItemTypes.KindData[auction.item.itemKind] : null;
        p.sendPlayer(
            new Messages.Notify('SHOP', 'SHOP_MISMATCH', [data ? data.name : ''])
        );
        this.auction.list(p, type);
    }

    handleStoreSell(message) {
        if (!isNearServiceNpc(this.player, 'Beginner shop')) return;
        const p = this.player;

        const itemIndex = parseInt(message[1]);

        const itemStore = p.items.itemStore[0];
        if (itemIndex < 0 || itemIndex >= itemStore.maxNumber) return;

        const item = itemStore.rooms[itemIndex];
        if (!item) return;

        const kind = item.itemKind;
        if (ItemTypes.isConsumableItem(kind) || ItemTypes.isLootItem(kind))
            return;

        // FIX: materials and worn-out gear are worth 0, and selling them made
        // them vanish for nothing.
        const price = ItemTypes.getEnchantSellPrice(item);
        if (!(price > 0)) {
            p.sendPlayer(
                new Messages.Notify('CHAT', 'ADMIN_MESSAGE', ['The shop has no use for that.'])
            );
            return;
        }

        const itemKind = item.itemKind;
        p.items.inventory.makeEmptyItem(itemIndex);
        p.items.modifyGold(price);
        const itemName = ItemTypes.KindData[itemKind].name;
        p.sendPlayer(new Messages.Notify('SHOP', 'SHOP_SOLD', [itemName]));
    }

    handleAuctionSell(message) {
        if (!isNearServiceNpc(this.player, 'Auction')) return;
        const p = this.player;

        const itemIndex = parseInt(message[0]),
            price = parseInt(message[1]);
        if (itemIndex < 0 || itemIndex >= p.items.inventory.maxNumber) return;
        // Nobody can buy a listing for 0 gold (_requireGold()).
        if (!(price >= 1)) {
            p.sendPlayer(
                new Messages.Notify('CHAT', 'ADMIN_MESSAGE', ['The price must be at least 1 gold.'])
            );
            return;
        }

        const item = p.items.inventory.rooms[itemIndex];
        if (!item) return;

        const kind = item.itemKind;
        if (ItemTypes.isConsumableItem(kind) || ItemTypes.isLootItem(kind))
            return;

        // FIX: buyers only get to see armor and weapons (world/auction.js list()),
        // so anything else sat there for good.
        if (!ItemTypes.isEquipment(kind)) {
            p.sendPlayer(
                new Messages.Notify('CHAT', 'ADMIN_MESSAGE', ['Only armor and weapons can be auctioned.'])
            );
            return;
        }

        if (kind) {
            if (this.auction.add(this.player, item, price, itemIndex)) {
                this.auction.list(this.player, 0);
            }
        }
    }

    handleAuctionOpen(message) {
        if (!isNearServiceNpc(this.player, 'Auction')) return;

        const type = parseInt(message[0]);
        if (type >= 0 && type <= 3) this.auction.list(this.player, type);
    }

    handleAuctionBuy(message) {
        if (!isNearServiceNpc(this.player, 'Auction')) return;
        const p = this.player;

        const auctionIndex = parseInt(message[0]),
            type = parseInt(message[1]);
        if (
            auctionIndex < 0 ||
            auctionIndex >= this.auction.auctions.length
        )
            return;
        if (type < 0 || type > 3) return;

        const auctions = this.auction;
        const auction = this.auction.auctions[auctionIndex];
        if (!auction) return;
        if (!this._isListingCurrent(auctionIndex, auction)) {
            this._sendListingChanged(auction, type);
            return;
        }
        if (auction.playerName === p.name) return;

        const price = auction.price;
        if (price < 0) return;

        if (!this._requireGold(price)) return;

        if (!p.items.inventory.hasRoom()) {
            p.sendPlayer(new Messages.Notify('SHOP', 'SHOP_NOSPACE'));
            return;
        }

        const itemKind = auction.item.itemKind;
        if (auctions.putItem(this.player, auction.item)) {
            p.items.modifyGold(-price);
            const itemName = ItemTypes.KindData[itemKind].name;
            p.sendPlayer(new Messages.Notify('SHOP', 'SHOP_SOLD', [itemName]));

            const auctionPlayer = this.world.getPlayerByName(
                auction.playerName
            );
            if (auctionPlayer) {
                auctionPlayer.items.modifyGold(price);
            } else {
                // (queued if the userserver link is down)
                this.userHandler.sendPlayerGold(auction.playerName, price);
            }
            this.auction.remove(auctionIndex);
            this.auction.persist(p, auctionPlayer);
            this.auction.list(this.player, type);
        }
    }

    handleAuctionDelete(message) {
        if (!isNearServiceNpc(this.player, 'Auction')) return;
        const p = this.player;

        const auctionIndex = parseInt(message[0]),
            type = parseInt(message[1]);
        if (
            auctionIndex < 0 ||
            auctionIndex >= this.auction.auctions.length
        )
            return;
        if (type < 0 || type > 3) return;

        const auctions = this.auction;
        const auction = auctions.auctions[auctionIndex];
        if (!auction) return;
        if (!this._isListingCurrent(auctionIndex, auction)) {
            this._sendListingChanged(auction, type);
            return;
        }

        if (auction.playerName !== p.name) {
            return;
        }

        if (!p.items.inventory.hasRoom()) {
            p.sendPlayer(new Messages.Notify('SHOP', 'SHOP_NOSPACE'));
            return;
        }

        const itemKind = auction.item.itemKind;
        if (auctions.putItem(this.player, auction.item)) {
            const itemName = ItemTypes.KindData[itemKind].name;
            p.sendPlayer(
                new Messages.Notify('SHOP', 'SHOP_REMOVED', [itemName])
            );
            this.auction.remove(auctionIndex);
            this.auction.persist(p);
            this.auction.list(this.player, type);
        }
    }

    handleStoreModItem(msg) {
        const p = this.player;

        const modType = parseInt(msg[0]),
            type = parseInt(msg[1]),
            itemIndex = parseInt(msg[2]);

        // modType 0 = repair, 1 = enchant (see servicenpc.js).
        if (!isNearServiceNpc(this.player, modType === 0 ? 'Repair' : 'Enchant'))
            return;

        if (type === 0 || type === 2) {
            const itemStore = p.items.itemStore[type];
            if (itemIndex < 0 || itemIndex >= itemStore.maxNumber) return;
            const item = p.items.itemStore[type].rooms[itemIndex];
            if (modType === 0) this._repairItem(type, item, itemIndex);
            if (modType === 1) this._enchantItem(type, item, itemIndex);
        }
    }

    _repairItem(type, item, index) {
        const p = this.player;

        let price = 0;

        if (!(item && item.itemKind)) return;

        if (!ItemTypes.isEquipment(item.itemKind)) return;

        if (item.itemDurability === item.itemDurabilityMax) return;

        // EXPLOIT FIX: getRepairPrice() used getEnchantPrice(), which is NaN
        // for items at +25 or higher, and `1 + ~~NaN` made those repairs cost
        // 1 gold. Refuse when the underlying price isn't a real number.
        if (
            item.itemNumber > 1 &&
            !Number.isFinite(ItemTypes.getEnchantPrice(item, true))
        )
            return;
        price = ~~ItemTypes.getRepairPrice(item);
        if (!Number.isFinite(price) || price <= 0) return;

        if (!this._requireGold(price)) return;

        item.itemDurabilityMax -= 50;
        item.itemDurability = item.itemDurabilityMax;
        if (item.itemDurabilityMax <= 0) {
            item = null;
            p.items.itemStore[type].makeEmptyItem(index);
            p.sendPlayer(
                new Messages.ItemSlot(type, [{ slot: index, itemKind: -1 }])
            );
            return;
        }

        console.info('itemNumber=' + item.itemNumber);
        item.slot = index;
        // EXPLOIT FIX: the charge's result was ignored; a failed charge
        // still repaired the item for free.
        if (!p.items.modifyGold(-price)) {
            p.sendPlayer(new Messages.ItemSlot(type, [item]));
            return;
        }

        p.sendPlayer(new Messages.ItemSlot(type, [item]));
        const itemName = ItemTypes.KindData[item.itemKind].name;
        p.sendPlayer(new Messages.Notify('SHOP', 'SHOP_REPAIRED', [itemName]));
    }

    _enchantItem(type, item, index) {
        const p = this.player;

        let price = 0;

        if (!(item && item.itemKind)) return;

        if (!ItemTypes.isEquipment(item.itemKind)) return;

        // EXPLOIT FIX: at +24 getEnchantPrice() returns NaN (the enchant
        // cap). `NaN <= 0` is false, _requireGold(NaN) passed, and
        // modifyGold(-NaN) silently charged nothing -- so items at the cap
        // could be enchanted forever for free. Reject non-finite prices, and
        // charge first, applying the enchant only if the charge succeeded.
        price = ItemTypes.getEnchantPrice(item);
        if (!Number.isFinite(price) || price <= 0) return;
        // The least experience an item of the new level has (as LootManager.getDrop()).
        const newExp = ItemTypes.itemExpForLevel[item.itemNumber];
        if (newExp === undefined) return;

        if (!this._requireGold(price)) return;
        if (!p.items.modifyGold(-price)) return;

        // FIX: this was the experience of the level before, so enchanting threw
        // away what the item had earned and it needed a level's worth more.
        item.itemExperience = Math.max(item.itemExperience, newExp);
        item.itemNumber++;

        item.slot = index;

        p.sendPlayer(new Messages.ItemSlot(type, [item]));
        console.info('itemNumber=' + item.itemNumber);
        const itemName = ItemTypes.KindData[item.itemKind].name;
        p.sendPlayer(new Messages.Notify('SHOP', 'SHOP_ENCHANTED', [itemName]));
    }

    handleStoreBuy(message) {
        if (!isNearServiceNpc(this.player, 'Beginner shop')) return;
        const p = this.player;

        const itemKind = parseInt(message[1]);
        let itemCount = parseInt(message[2]);
        let price = 0;

        if (!itemKind || itemCount <= 0) {
            return;
        }

        if (itemKind < 0 || !Object.hasOwn(ItemTypes.KindData, itemKind))
            return;

        const itemData = ItemTypes.KindData[itemKind];

        const itemName = itemData.name;
        price = ItemTypes.getBuyPrice(itemKind);
        if (price > 0) {
            if (ItemTypes.Store.isBuyMultiple(itemKind)) {
                itemCount = itemData.buyCount;
            } else {
                itemCount = 1;
            }
            if (!this._requireGold(price)) return;

            const consume = ItemTypes.isConsumableItem(itemKind);
            if (consume || (!consume && p.items.inventory.hasRoom())) {
                const item = new ItemRoom([itemKind, itemCount, null, null, 0]);
                const res = p.items.inventory.putItem(item);
                if (res === -1) return;
                p.items.modifyGold(-price);
                p.sendPlayer(
                    new Messages.Notify('SHOP', 'SHOP_BUY', [itemName])
                );
            } else {
                p.sendPlayer(new Messages.Notify('SHOP', 'SHOP_NOSPACE'));
            }
        }
    }

    handleCraft(message) {
        if (!isNearServiceNpc(this.player, 'Craft')) return;
        const p = this.player;

        const craftId = parseInt(message[0]);
        let itemCount = parseInt(message[1]);
        let price = 0;

        if (itemCount <= 0) {
            return;
        }

        if (craftId < 0 || craftId >= ItemData.CraftData.length) return;

        const craftData = ItemData.CraftData[craftId];

        const itemKind = Number(craftData.o);

        if (!Object.hasOwn(ItemTypes.KindData, itemKind)) {
            console.error(
                'handleCraft - itemData not found for kind: ' + itemKind
            );
            return;
        }

        const itemData = ItemTypes.KindData[itemKind];

        const itemName = itemData.name;
        price = ItemTypes.getCraftPrice(itemKind);
        if (!Number.isFinite(price) || price < 0 || itemData.legacy) return;

        if (ItemTypes.Store.isBuyMultiple(itemKind)) {
            itemCount =
                itemCount < itemData.buyCount ? itemCount : itemData.buyCount;
        } else {
            itemCount = 1;
        }

        price = price * itemCount;

        // FIX: crafting materials (iron ingots) cost no gold, only their
        // ingredients, and _requireGold() refuses a price of 0.
        if (price > 0 && !this._requireGold(price)) return;

        if (itemData.craft.length === 0) return;

        for (const it of craftData.i) {
            if (!p.items.inventory.hasItems(it[0], it[1] * itemCount)) {
                p.sendPlayer(new Messages.Notify('SHOP', 'SHOP_NOCRAFTITEMS'));
                return;
            }
        }

        if (!p.items.inventory.hasRoom()) {
            p.sendPlayer(new Messages.Notify('SHOP', 'SHOP_NOSPACE'));
            return;
        }

        let durability = 0;
        if (ItemTypes.isWeapon(itemKind) || ItemTypes.isArmor(itemKind))
            durability = 900;

        const item = new ItemRoom([
            itemKind,
            itemCount,
            durability,
            durability
        ]);
        if (p.items.inventory.putItem(item) === -1) return;

        if (price > 0) p.items.modifyGold(-price);
        for (const it of craftData.i) {
            p.items.inventory.removeItemKind(it[0], it[1] * itemCount);
        }

        p.sendPlayer(new Messages.Notify('SHOP', 'SHOP_BUY', [itemName]));
    }
}

export default ShopHandler;
