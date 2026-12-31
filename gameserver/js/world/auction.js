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
import ItemRoom from '../items/itemroom.js';
import { ItemTypes } from '../core/common.js';
import { auctionEntriesMax } from '../net/format.js';
import { MainConfig } from '../core/context.js';

class AuctionRecord {
    constructor(playerName, price, item) {
        this.playerName = playerName;
        this.price = price;
        this.item = item;
    }

    // { seller, price, item: { kind, count, durability, durabilityMax,
    // experience } } -- the JSON the userserver saves.
    save() {
        const [kind, count, durability, durabilityMax, experience] = this.item.toArrayNoSlot();
        return {
            seller: this.playerName,
            price: this.price,
            item: { kind, count, durability, durabilityMax, experience }
        };
    }

    toArray() {
        let cols = [this.playerName, this.price];
        cols = cols.concat(this.item.toArray());
        return cols;
    }
}

// A client names a listing by its index here, 0 to auctionEntriesMax
// (net/format.js).
const INDEXES = auctionEntriesMax + 1;

class Auction {
    constructor(world = null) {
        // A listing that is gone leaves null. Its index is only given out again
        // once every other one has been (add()), so a click on an old list
        // never names a listing that came later.
        this.auctions = [];
        this.nextIndex = 0;
        this.loaded = false; // the saved listings have arrived (load())
        this.world = world;
    }

    persist(...players) {
        for (const p of players) {
            if (p && typeof p.save === 'function') p.save(true);
        }
        if (this.world) this.save(this.world);
    }

    load(data) {
        console.info('auction - load: ' + (Array.isArray(data) ? data.length + ' listing(s)' : 'nothing'));

        if (!Array.isArray(data)) {
            console.warn('auction - load: no data supplied, skipping.');
            return;
        }
        // The link to the userserver came back: the listings here are newer than
        // the saved ones, which would bring back items already sold.
        if (this.loaded) {
            if (this.world) this.save(this.world);
            return;
        }
        // Saved listings have arrived (possibly none), so saving can no
        // longer wipe them -- see save().
        this.loaded = true;

        if (data.length === 0) return;

        const auctions = [];
        // Each record: { seller, price, item: { kind, count, durability,
        // durabilityMax, experience } } (see save()).
        for (const rec of data) {
            if (!rec || typeof rec !== 'object' || !rec.item) continue;
            const item = rec.item;
            const record = new AuctionRecord(
                rec.seller,
                parseInt(rec.price),
                new ItemRoom([
                    parseInt(item.kind),
                    parseInt(item.count),
                    parseInt(item.durability),
                    parseInt(item.durabilityMax),
                    parseInt(item.experience)
                ])
            );
            auctions.push(record);
        }
        this.auctions = auctions;
        this.nextIndex = auctions.length % INDEXES;
    }

    save(world) {
        // SAFETY: until the userserver has sent the saved listings this list
        // is just the empty starting one, and saving it would erase them.
        // Nothing can have changed yet (add() refuses), so there is nothing to
        // save.
        if (!this.loaded) {
            console.warn('auction - save: listings not loaded yet, not saving.');
            return true;
        }
        console.debug('auction - save: ' + this.auctions.length + ' slot(s)');

        const data = [];
        for (const auction of this.auctions) {
            if (auction) data.push(auction.save());
        }

        if (world.userServer.isConnected()) {
            world.userServer.sendAuctionsData(data);
            return true;
        } else {
            console.info('auction save: userserver not connected.');
        }
        return false;
    }

    // The item is taken from slot `index` of the player's store `type` (0 bag, 2
    // equipment).
    add(player, item, price, index, type = 0) {
        // SAFETY: load() replaces the whole list, so an item listed before it
        // would be gone.
        if (!this.loaded) {
            player.sendPlayer(
                new Messages.Notify('CHAT', 'ADMIN_MESSAGE', ['The auction is still loading, try again in a moment.'])
            );
            return false;
        }
        let activeCount = 0;
        let ownCount = 0;
        for (const a of this.auctions) {
            if (!a) continue;
            activeCount++;
            if (a.playerName === player.name) ownCount++;
        }
        if (activeCount >= auctionEntriesMax) {
            player.sendPlayer(new Messages.Notify('AUCTION', 'AUCTION_FULL'));
            return false;
        }
        // Without a limit one player could take every slot (auctionEntriesMax) and
        // lock everyone else out.
        const ownLimit = MainConfig.auction_max_listings_per_player;
        if (ownCount >= ownLimit) {
            player.sendPlayer(new Messages.Notify('AUCTION', 'AUCTION_LIMIT', [ownLimit]));
            return false;
        }

        const auction = new AuctionRecord(player.name, price, item);
        // One is free: fewer than auctionEntriesMax are in use.
        while (this.auctions[this.nextIndex]) this.nextIndex = (this.nextIndex + 1) % INDEXES;
        this.auctions[this.nextIndex] = auction;
        this.nextIndex = (this.nextIndex + 1) % INDEXES;
        player.items.removeSlot(type, index);
        this.persist(player);
        player.sendPlayer(new Messages.Notify('AUCTION', 'AUCTION_ADDED'));
        return true;
    }

    remove(index) {
        if (index < 0 || index >= this.auctions.length) return;

        this.auctions[index] = null;
    }

    // UW_PLAYERS_DELETED (user/userserverlink.js): an account was deleted.
    // Listings are keyed by character name and character names are freed on
    // deletion, so without this a new character that took the name would own
    // them (withdraw the items, collect the sale gold).
    removeBySellers(names) {
        if (!Array.isArray(names) || names.length === 0) return;
        const gone = new Set(names.map((n) => String(n).toLowerCase()));
        let changed = false;
        for (let i = 0; i < this.auctions.length; i++) {
            const a = this.auctions[i];
            if (a && gone.has(String(a.playerName).toLowerCase())) {
                this.auctions[i] = null;
                changed = true;
            }
        }
        if (changed && this.world) this.save(this.world);
    }

    putItem(player, item) {
        return player.items.inventory.putItem(item) >= 0;
    }

    // Sends the player the listings of a tab. Returns how many there are.
    list(player, type) {
        // Remember exactly which listing each index pointed at when this
        // player was shown the list -- see ShopHandler._shownListing().
        const view = new Map();
        for (let index = 0; index < this.auctions.length; index++) {
            const auction = this.auctions[index];
            if (!auction) {
                continue;
            }
            const kind = auction.item.itemKind;
            const pc = player.name === auction.playerName;
            if (
                (type === 1 && !pc && ItemTypes.isArmor(kind)) ||
                (type === 2 && !pc && ItemTypes.isWeapon(kind)) ||
                (type === 0 && pc)
            ) {
                view.set(index, auction);
            }
        }
        player.auctionView = view;
        player.sendPlayer(new Messages.AuctionOpen(type, [...view]));
        return view.size;
    }
}

export { AuctionRecord };
export default Auction;
