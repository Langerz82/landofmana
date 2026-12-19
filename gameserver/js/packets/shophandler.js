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

import Messages from '../message.js';
import ItemData from '../data/itemdata.js';
import { ItemTypes } from '../common.js';
import ItemRoom from '../items/itemroom.js';
import { isNearServiceNpc } from './servicenpc.js';

class ShopHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.world = this.ph.world;
        this.player = this.ph.player;
    }

    // SIMPLIFY: the "does the player have enough gold? if not, notify
    // SHOP_NOGOLD and bail" check was copy-pasted (with minor formatting
    // differences) in handleAuctionBuy, _repairItem, _enchantItem,
    // handleStoreBuy, and handleCraft below. Centralized here -- already
    // sends the notify on failure, so callers just do
    // `if (!this._requireGold(price)) return;`.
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

    // FIX: auction indices get reused -- remove() trims trailing empty slots
    // and add() then appends into them -- so a client holding a stale list
    // could buy (or delete) a different listing, at a different price, than
    // the one it was shown. Only honour an index that still points at the
    // exact listing this player was last sent (Auction.list() records it).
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
        this.world.auction.list(p, type);
    }

    handleStoreSell(message) {
        if (!isNearServiceNpc(this.player, 'Beginner shop')) return;
        const p = this.player;

        const type = parseInt(message[0]);
        const itemIndex = parseInt(message[1]);

        // FIX: unlike its sibling handlers (handleAuctionSell,
        // handleStoreModItem, both just below), this had no explicit
        // bounds check on itemIndex before indexing into the store. Not
        // currently exploitable -- `rooms` is a plain object keyed by
        // index, not an array, so an out-of-range numeric key just reads
        // back `undefined` and the `!item` guard right after catches it --
        // but it's a landmine for a future refactor to an array-backed
        // store, and inconsistent with the pattern used everywhere else in
        // this file. Aligning it here.
        const itemStore = p.items.itemStore[0];
        if (itemIndex < 0 || itemIndex >= itemStore.maxNumber) return;

        const item = itemStore.rooms[itemIndex];
        if (!item) return;

        const kind = item.itemKind;
        if (ItemTypes.isConsumableItem(kind) || ItemTypes.isLootItem(kind))
            return;

        const price = ItemTypes.getEnchantSellPrice(item);
        if (price < 0) return;

        const itemKind = item.itemKind;
        //gold = p.gold[0];
        p.items.inventory.makeEmptyItem(itemIndex);
        p.items.modifyGold(price);
        const itemName = ItemTypes.KindData[itemKind].name;
        p.sendPlayer(new Messages.Notify('SHOP', 'SHOP_SOLD', [itemName]));
    }

    // NOTE: was flagged "Revise below!!!!!!!!!!!!!!" -- the specific issues
    // that comment was almost certainly about (missing empty-slot guard,
    // and the auction-full/declined-listing item-loss bug) are already
    // covered by the two FIX comments below. Nothing else stood out on
    // review; left as a plain NOTE rather than deleting outright in case
    // there's a concern this pass didn't catch.
    handleAuctionSell(message) {
        if (!isNearServiceNpc(this.player, 'Auction')) return;
        const p = this.player;

        const itemIndex = parseInt(message[0]),
            price = parseInt(message[1]);
        if (
            price < 0 ||
            itemIndex < 0 ||
            itemIndex >= p.items.inventory.maxNumber
        )
            return;

        const item = p.items.inventory.rooms[itemIndex];
        // FIX: itemIndex being within range doesn't mean the slot is
        // occupied -- an empty room is a falsy/null entry, and dereferencing
        // item.itemKind below crashed the handler on client-triggerable
        // input (e.g. selling from an empty inventory slot).
        if (!item) return;

        const kind = item.itemKind;
        if (ItemTypes.isConsumableItem(kind) || ItemTypes.isLootItem(kind))
            return;

        if (kind) {
            // FIX: add() now reports whether the listing actually happened
            // (see the FIX comment on Auction.add() in world/auction.js --
            // it can decline once the auction house is at capacity). It
            // already clears the inventory slot itself on success, so the
            // extra unconditional `p.items.inventory.setItem(itemIndex,
            // null)` that used to run here regardless was both redundant on
            // success and, on a declined/full listing, would have wiped the
            // item out of the player's inventory anyway even though it was
            // never actually listed -- a real item-loss bug. Only refresh
            // the auction listing view if the item was actually added.
            if (this.world.auction.add(this.player, item, price, itemIndex)) {
                this.world.auction.list(this.player, 0);
            }
        }
    }

    handleAuctionOpen(message) {
        if (!isNearServiceNpc(this.player, 'Auction')) return;
        const p = this.player;

        const type = parseInt(message[0]);
        if (type >= 0 && type <= 3) this.world.auction.list(this.player, type);
    }

    handleAuctionBuy(message) {
        if (!isNearServiceNpc(this.player, 'Auction')) return;
        const p = this.player;

        const auctionIndex = parseInt(message[0]),
            type = parseInt(message[1]);
        if (
            auctionIndex < 0 ||
            auctionIndex >= this.world.auction.auctions.length
        )
            return;
        if (type < 0 || type > 3) return;

        const auctions = this.world.auction;
        const auction = this.world.auction.auctions[auctionIndex];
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
                if (this.world.userHandler)
                    this.world.userHandler.sendPlayerGold(
                        auction.playerName,
                        price
                    );
                else {
                    console.warn(
                        'packetHander handleAuctionBuy: no world userHandler.'
                    );
                }
            }
            this.world.auction.remove(auctionIndex);
            this.world.auction.persist(p, auctionPlayer);
            this.world.auction.list(this.player, type);
        }
    }

    handleAuctionDelete(message) {
        if (!isNearServiceNpc(this.player, 'Auction')) return;
        const p = this.player;

        const auctionIndex = parseInt(message[0]),
            type = parseInt(message[1]);
        if (
            auctionIndex < 0 ||
            auctionIndex >= this.world.auction.auctions.length
        )
            return;
        if (type < 0 || type > 3) return;

        const auctions = this.world.auction;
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
            this.world.auction.remove(auctionIndex);
            this.world.auction.persist(p);
            this.world.auction.list(this.player, type);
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

        //console.info("type=" + type + ",invNumber=" + inventoryNumber1);
        if (type === 0 || type === 2) {
            const itemStore = p.items.itemStore[type];
            // FIX: used `&&` instead of `||` -- an index can't simultaneously
            // be negative AND >= maxNumber, so this condition could never be
            // true and out-of-range indices were never rejected here.
            if (itemIndex < 0 || itemIndex >= itemStore.maxNumber) return;
            const item = p.items.itemStore[type].rooms[itemIndex];
            //console.info("item=" + JSON.stringify(item));
            if (modType === 0) this._repairItem(type, item, itemIndex);
            if (modType === 1) this._enchantItem(type, item, itemIndex);
        }
    }

    _repairItem(type, item, index) {
        const p = this.player;

        let itemKind = null,
            price = 0;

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
        // FIX: when an item's durability is fully worn out, `item` was set to
        // null and the store slot emptied, but the code right after
        // unconditionally did `item.slot = index` and then used `item` again
        // to build the response messages -- throwing on every full-durability
        // repair attempt instead of notifying the player it broke. Moved the
        // slot/notify logic into each branch so the null case sends a
        // "repaired but destroyed" style response instead of crashing.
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

        let itemKind = null,
            price = 0;

        if (!(item && item.itemKind)) return;

        if (!ItemTypes.isEquipment(item.itemKind)) return;

        // EXPLOIT FIX: at +24 getEnchantPrice() returns NaN (the enchant
        // cap). `NaN <= 0` is false, _requireGold(NaN) passed, and
        // modifyGold(-NaN) silently charged nothing -- so items at the cap
        // could be enchanted forever for free. Reject non-finite prices, and
        // charge first, applying the enchant only if the charge succeeded.
        price = ItemTypes.getEnchantPrice(item);
        if (!Number.isFinite(price) || price <= 0) return;
        if (ItemTypes.itemExpForLevel[item.itemNumber - 1] === undefined)
            return;

        if (!this._requireGold(price)) return;
        if (!p.items.modifyGold(-price)) return;

        item.itemExperience = ItemTypes.itemExpForLevel[item.itemNumber - 1];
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

        // NOTE: this used to be one `var` chain declaring all seven of
        // these together, including `itemName = null` -- dead, since
        // nothing read it before it was redeclared as `var itemName =
        // itemData.name` further down (once itemData exists). Split by
        // actual mutability: itemType/itemKind are never reassigned
        // (const); itemCount/price are (let); itemName's real declaration
        // moved down to where its value is actually available. Also dropped
        // a `const buyCount = 0;` from that same chain -- dead, nothing in
        // this function ever read it (the real buy-count check below
        // correctly reads itemData.buyCount instead). `goldCount` (also
        // part of the original chain) is gone entirely now -- see
        // ShopHandler._requireGold().
        const itemType = parseInt(message[0]);
        const itemKind = parseInt(message[1]);
        let itemCount = parseInt(message[2]);
        let price = 0;

        if (!itemKind || itemCount <= 0) {
            return;
        }

        // FIX: ItemTypes.KindData is a plain object (keyed by item id), not
        // an array -- `.length` is always undefined, so `itemKind >=
        // undefined` is always false and this bounds check silently never
        // rejected an out-of-range itemKind. `itemData` then came back
        // undefined and `itemData.name` below threw. Use the same
        // hasOwnProperty check the sibling handleCraft() already does correctly.
        if (itemKind < 0 || !ItemTypes.KindData.hasOwnProperty(itemKind))
            return;

        //console.info("itemKind="+itemKind);
        //console.info(JSON.stringify(ItemTypes));
        const itemData = ItemTypes.KindData[itemKind];

        const itemName = itemData.name;
        price = ItemTypes.getBuyPrice(itemKind);
        if (price > 0) {
            // FIX: for a "buy multiple" item kind, itemCount is correctly
            // overridden from the server-side itemData.buyCount, ignoring
            // whatever the client sent. But for every OTHER item kind,
            // itemCount was left as-is -- the raw client-supplied value
            // (format.js allows 0-100 for this field), while `price` stays
            // the flat single-unit price and is never scaled by itemCount
            // (unlike the sibling handleCraft(), which does `price = price
            // * itemCount`). A client could request itemCount=100 on any
            // non-buy-multiple item and receive 100 units of it for the
            // price of 1 -- a straightforward gold/item duplication
            // exploit. Non-buy-multiple items are only ever meant to be
            // purchased one at a time, so force itemCount to 1 here,
            // matching handleCraft()'s equivalent `else { itemCount = 1;
            // }` branch.
            if (ItemTypes.Store.isBuyMultiple(itemKind)) {
                itemCount = itemData.buyCount;
            } else {
                itemCount = 1;
            }
            if (!this._requireGold(price)) return;

            const consume = ItemTypes.isConsumableItem(itemKind);
            if (consume || (!consume && p.items.inventory.hasRoom())) {
                // FIX: was `new ItemRoom([itemKind, itemCount, 0, 0, 0])` --
                // baseitem.js's set() now only treats null/undefined as
                // "use the default durability", not 0 (see its own FIX
                // comment: a literal 0 here used to be indistinguishable
                // from a genuinely-broken reloaded item's real saved
                // durability). Passing null for a freshly bought item
                // correctly gives it full default durability.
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

        // NOTE: same story as handleStoreBuy above -- split a single `var`
        // chain (which included a dead `itemName = null` initializer and a
        // dead `buyCount = 0` never read anywhere in this function) by
        // actual mutability.
        const craftId = parseInt(message[0]);
        let itemCount = parseInt(message[1]);
        let price = 0;

        if (itemCount <= 0) {
            return;
        }

        if (craftId < 0 || craftId >= ItemData.CraftData.length) return;

        const craftData = ItemData.CraftData[craftId];

        const itemKind = Number(craftData.o);

        //console.info("itemKind="+itemKind);
        //console.info(JSON.stringify(ItemTypes));
        if (!ItemTypes.KindData.hasOwnProperty(itemKind)) {
            console.error(
                'handleCraft - itemData not found for kind: ' + itemKind
            );
            return;
        }

        const itemData = ItemTypes.KindData[itemKind];

        const itemName = itemData.name;
        price = ItemTypes.getCraftPrice(itemKind);
        if (price < 0) return;

        if (ItemTypes.Store.isBuyMultiple(itemKind)) {
            itemCount =
                itemCount < itemData.buyCount ? itemCount : itemData.buyCount;
        } else {
            itemCount = 1;
        }

        price = price * itemCount;

        if (!this._requireGold(price)) return;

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

        // FIX: isWeapon()/isArmor() were called with no argument, so `kind`
        // was always undefined inside them and both always returned false
        // -- every crafted item (weapons and armor included) silently got
        // durability 0/0 instead of 900. Worse, _repairItem() above bails
        // out early when `item.itemDurability === item.itemDurabilityMax`
        // (0 === 0 here), so a crafted weapon/armor piece came out
        // permanently stuck at 0 durability with no way to repair it.
        // Passing itemKind (already resolved above from craftData.o) fixes
        // both checks.
        let durability = 0;
        if (ItemTypes.isWeapon(itemKind) || ItemTypes.isArmor(itemKind))
            durability = 900;

        // FIX: gold and crafting materials used to be deducted BEFORE
        // attempting to place the crafted item, with no rollback if
        // putItem() then returned -1 (no room) -- unlike handleStoreBuy()
        // just above, which already creates+places the item first and only
        // deducts gold once that succeeds. hasRoom() is checked right
        // above and nothing between here and putItem() can consume a room
        // slot, so this wasn't practically triggerable today, but it's the
        // same "deduct first, trust a later step" ordering that's a latent
        // risk the moment inventory/stacking logic changes. Creating and
        // placing the item first, deducting only on success, matches
        // handleStoreBuy()'s safer ordering.
        const item = new ItemRoom([
            itemKind,
            itemCount,
            durability,
            durability
        ]);
        if (p.items.inventory.putItem(item) === -1) return;

        p.items.modifyGold(-price);
        for (const it of craftData.i) {
            p.items.inventory.removeItemKind(it[0], it[1] * itemCount);
        }

        p.sendPlayer(new Messages.Notify('SHOP', 'SHOP_BUY', [itemName]));
    }
}

export default ShopHandler;
