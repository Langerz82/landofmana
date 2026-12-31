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
import protocol from '../net/protocol.js';
import ItemData from '../data/itemdata.js';
import { ItemTypes } from '../core/common.js';
import ItemRoom from '../items/itemroom.js';
import { isNearServiceNpc } from './servicenpc.js';
import { trade } from './trade.js';

// How long a request made on reaching an NPC waits for the player to get there.
const ARRIVAL_RETRIES = 10;
const ARRIVAL_RETRY_MS = 50;

// Being sent the auction listings uses up a player's time: this much each time, and
// for each entry. They can be so far ahead before they have to wait (_sendListings()).
const LISTINGS_MS = 500;
const LISTING_MS = 0.25;
const LISTINGS_AHEAD_MS = 2000;

// Shops, crafting, repairs, enchanting and the auction house. Each handler checks
// the request and leaves the paying and giving to trade() (trade.js).
class ShopHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.world = this.ph.world;
        this.auction = this.world.auction;
        this.userServer = this.world.userServer;
        this.player = this.ph.player;
        this.listingsUntil = 0;
        this.listingsTimer = null;
    }

    // Tells the player about a trade: SHOP_BUY, SHOP_SOLD, ... and the item's name.
    _notify(what, itemKind) {
        this.player.sendPlayer(
            new Messages.Notify('SHOP', what, [ItemTypes.KindData[itemKind].name])
        );
    }

    // The listing at `index`, or null if it isn't the one the player was shown
    // there: they are told, and sent the list as it is now.
    _shownListing(index, type) {
        const auction = this.auction.auctions[index];
        const view = this.player.auctionView;
        const shown = view && view.get(index);
        if (auction && shown === auction) return auction;
        if (auction || shown) this._sendListingChanged(shown || auction, type);
        return null;
    }

    _sendListingChanged(auction, type) {
        const p = this.player;
        const data = auction.item ? ItemTypes.KindData[auction.item.itemKind] : null;
        p.sendPlayer(
            new Messages.Notify('SHOP', 'SHOP_MISMATCH', [data ? data.name : ''])
        );
        this._sendListings(type);
    }

    // SECURITY: the list can be thousands of entries, and a few bytes ask for it.
    // Asked for too often, it comes a little later: once, for the tab asked for last
    // (the clients show no other).
    _sendListings(type) {
        this.listingsType = type;
        if (this.listingsTimer) return;
        const now = Date.now();
        const wait = this.listingsUntil - now - LISTINGS_AHEAD_MS;
        if (wait > 0) {
            this.listingsTimer = setTimeout(() => {
                this.listingsTimer = null;
                if (!this.ph.connection.isClosed) this._sendListings(this.listingsType);
            }, wait);
            return;
        }
        const count = this.auction.list(this.player, type);
        this.listingsUntil = Math.max(now, this.listingsUntil) + LISTINGS_MS + count * LISTING_MS;
    }

    // The item in a slot of the bag (type 0) or the equipment (2), or null.
    _ownItem(type, index) {
        if (type !== 0 && type !== 2) return null;
        return this.player.items.itemStore[type].rooms[index] || null;
    }

    handleStoreSell(message) {
        if (!isNearServiceNpc(this.player, 'Beginner shop')) return;
        const p = this.player;

        const type = parseInt(message[0]),
            itemIndex = parseInt(message[1]);

        const item = this._ownItem(type, itemIndex);
        if (!item) return;

        const kind = item.itemKind;
        if (ItemTypes.isConsumableItem(kind) || ItemTypes.isLootItem(kind))
            return;

        // Materials and worn-out gear are worth 0: refused rather than taken
        // for nothing.
        const price = ItemTypes.getEnchantSellPrice(item);
        if (!(price > 0)) {
            p.sendPlayer(
                new Messages.Notify('CHAT', 'ADMIN_MESSAGE', ['The shop has no use for that.'])
            );
            return;
        }

        const itemKind = item.itemKind;
        p.items.removeSlot(type, itemIndex);
        p.items.receiveGold(price);
        this._notify('SHOP_SOLD', itemKind);
    }

    handleAuctionSell(message) {
        if (!isNearServiceNpc(this.player, 'Auction')) return;
        const p = this.player;

        // (an older client sends no type: it is the bag)
        const itemIndex = parseInt(message[0]),
            price = parseInt(message[1]),
            type = parseInt(message[2] ?? 0);
        // Nobody can buy a listing for 0 gold (handleAuctionBuy()).
        if (!(price >= 1)) {
            p.sendPlayer(
                new Messages.Notify('CHAT', 'ADMIN_MESSAGE', ['The price must be at least 1 gold.'])
            );
            return;
        }
        if (price > protocol.LIMITS.itemPriceMax) {
            p.sendPlayer(
                new Messages.Notify('CHAT', 'ADMIN_MESSAGE', [
                    'The price can be at most ' + protocol.LIMITS.itemPriceMax + ' gold.'
                ])
            );
            return;
        }

        const item = this._ownItem(type, itemIndex);
        if (!item) return;

        const kind = item.itemKind;
        if (ItemTypes.isConsumableItem(kind) || ItemTypes.isLootItem(kind))
            return;

        // Buyers only get to see armor and weapons (world/auction.js list()).
        if (!ItemTypes.isEquipment(kind)) {
            p.sendPlayer(
                new Messages.Notify('CHAT', 'ADMIN_MESSAGE', ['Only armor and weapons can be auctioned.'])
            );
            return;
        }

        if (kind) {
            if (this.auction.add(this.player, item, price, itemIndex, type)) {
                this.auction.list(this.player, 0);
            }
        }
    }

    handleAuctionOpen(message, retries = ARRIVAL_RETRIES) {
        clearTimeout(this.auctionOpenTimer);
        if (this.ph.connection.isClosed) return;
        const p = this.player;
        if (!isNearServiceNpc(p, 'Auction')) {
            // The client asks as soon as its player reaches the NPC, when they can
            // still be on their last steps here. Unanswered, its window
            // would stay empty.
            if (retries > 0 && (p.isMoving() || p.isMovingPath()))
                this.auctionOpenTimer = setTimeout(
                    () => this.handleAuctionOpen(message, retries - 1),
                    ARRIVAL_RETRY_MS
                );
            return;
        }

        const type = parseInt(message[0]);
        if (type >= 0 && type <= 3) this._sendListings(type);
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
        const auction = this._shownListing(auctionIndex, type);
        if (!auction) return;
        if (auction.playerName === p.name) return;

        const { price, item, playerName } = auction;
        if (!(price > 0)) return;

        const itemKind = item.itemKind;
        const bought = trade(p, {
            price,
            needsRoom: true,
            give: () => auctions.putItem(p, item)
        });
        if (!bought) return;
        this._notify('SHOP_BUY', itemKind);

        const seller = this.world.getPlayerByName(playerName);
        if (seller) seller.items.receiveGold(price);
        // (queued if the userserver link is down)
        else this.userServer.sendPlayerGold(playerName, price);

        auctions.remove(auctionIndex);
        auctions.persist(p, seller);
        this._sendListings(type);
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
        const auction = this._shownListing(auctionIndex, type);
        if (!auction) return;

        if (auction.playerName !== p.name) {
            return;
        }

        const { item } = auction;
        const itemKind = item.itemKind;
        const returned = trade(p, {
            price: 0,
            needsRoom: true,
            give: () => auctions.putItem(p, item)
        });
        if (!returned) return;
        this._notify('SHOP_REMOVED', itemKind);
        auctions.remove(auctionIndex);
        auctions.persist(p);
        this._sendListings(type);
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

    // Sends the player a slot that was changed in place.
    _sendSlot(type, item, index) {
        item.slot = index;
        this.player.sendPlayer(new Messages.ItemSlot(type, [item]));
    }

    _repairItem(type, item, index) {
        const p = this.player;

        if (!(item && item.itemKind)) return;
        if (!ItemTypes.isEquipment(item.itemKind)) return;
        if (item.itemDurability === item.itemDurabilityMax) return;

        // Each repair wears it a little for good. One that can't take another
        // stays as it is, and the player is told why.
        if (!ItemTypes.canRepair(item)) {
            this._notify('SHOP_TOO_WORN', item.itemKind);
            return;
        }
        const durability = item.itemDurabilityMax - ItemTypes.REPAIR_WEAR;

        // (NaN for an item of no known kind)
        const price = Math.floor(ItemTypes.getRepairPrice(item));
        if (!(price > 0)) return;

        const repaired = trade(p, {
            price,
            give: () => {
                item.itemDurabilityMax = item.itemDurability = durability;
            }
        });
        if (!repaired) return;
        this._sendSlot(type, item, index);
        this._notify('SHOP_REPAIRED', item.itemKind);
        // That was the last time: it breaks once this is used up (items/equipment.js).
        if (!ItemTypes.canRepair(item)) this._notify('SHOP_TOO_WORN', item.itemKind);
    }

    _enchantItem(type, item, index) {
        if (!(item && item.itemKind)) return;
        if (!ItemTypes.isEquipment(item.itemKind)) return;

        // (NaN at the enchant cap)
        const price = ItemTypes.getEnchantPrice(item);
        if (!(price > 0)) return;
        // The least experience an item of the new level has (as LootManager.getDrop()).
        const newExp = ItemTypes.itemExpForLevel[item.itemNumber];
        if (newExp === undefined) return;

        const enchanted = trade(this.player, {
            price,
            give: () => {
                // (what the item had already earned is kept)
                item.itemExperience = Math.max(item.itemExperience, newExp);
                item.itemNumber++;
            }
        });
        if (!enchanted) return;
        this._sendSlot(type, item, index);
        this._notify('SHOP_ENCHANTED', item.itemKind);
    }

    handleStoreBuy(message) {
        if (!isNearServiceNpc(this.player, 'Beginner shop')) return;
        const inventory = this.player.items.inventory;

        const itemKind = parseInt(message[1]);
        if (!itemKind || parseInt(message[2]) <= 0) return;
        if (itemKind < 0 || !Object.hasOwn(ItemTypes.KindData, itemKind))
            return;
        // Not sold any more: the shop doesn't list it.
        if (ItemTypes.KindData[itemKind].legacy) return;

        const price = ItemTypes.getBuyPrice(itemKind);
        if (!(price > 0)) return;
        // Sold in packs of a fixed size, whatever count the client sends.
        const itemCount = ItemTypes.Store.isBuyMultiple(itemKind)
            ? ItemTypes.KindData[itemKind].buyCount
            : 1;

        const bought = trade(this.player, {
            price,
            // (consumables may fit on a stack)
            needsRoom: !ItemTypes.isConsumableItem(itemKind),
            give: () =>
                inventory.putItem(new ItemRoom([itemKind, itemCount, null, null, 0])) !== -1
        });
        if (bought) this._notify('SHOP_BUY', itemKind);
    }

    handleCraft(message) {
        if (!isNearServiceNpc(this.player, 'Craft')) return;
        const inventory = this.player.items.inventory;

        const craftId = parseInt(message[0]);
        let itemCount = parseInt(message[1]);
        if (itemCount <= 0) return;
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
        if (itemData.legacy || itemData.craft.length === 0) return;

        itemCount = ItemTypes.Store.isBuyMultiple(itemKind)
            ? Math.min(itemCount, itemData.buyCount)
            : 1;
        const isGear = ItemTypes.isWeapon(itemKind) || ItemTypes.isArmor(itemKind);
        const durability = isGear ? 900 : 0;

        const crafted = trade(this.player, {
            // (0 for materials such as iron ingots: only their ingredients)
            price: ItemTypes.getCraftPrice(itemKind) * itemCount,
            ingredients: craftData.i.map(([kind, count]) => [kind, count * itemCount]),
            needsRoom: true,
            give: () =>
                inventory.putItem(new ItemRoom([itemKind, itemCount, durability, durability])) !== -1
        });
        if (crafted) this._notify('SHOP_BUY', itemKind);
    }
}

export default ShopHandler;
