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
// Buying, selling, crafting, repairing, enchanting and auctions
// (packets/shophandler.js): what a player pays, gets and is told.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import { Types, ItemTypes } from '../../js/core/common.js';
import ItemData from '../../js/data/itemdata.js';
import { trade } from '../../js/packets/trade.js';

const M = Types.Messages;
const FLASK = 34; // 10 for 100 gold
const SWORD = 201; // 2000 gold
const BANK = 6, REPAIR = 9, CRAFT = 31, SHOP = 36, ENCHANT = 42, AUCTION = 1;

const item = (slot, kind, count = 1, durability = 900, experience = 0) => ({
    slot, kind, count,
    durability: kind === SWORD ? durability : 0, durabilityMax: kind === SWORD ? 900 : 0, experience
});
const full = (kind) => Array.from({ length: 30 }, (_, i) => item(i, kind, kind === SWORD ? 1 : 100));

function setup(t) {
    const w = makeWorld(t);
    w.world.auction.load([]);
    [BANK, REPAIR, CRAFT, SHOP, ENCHANT, AUCTION].forEach((kind, i) =>
        w.map.entities.npcs.set(i + 1, { id: i + 1, kind, x: 168, y: 168 }));
    const join = (name, gold, inventory = []) => {
        const p = w.join(name, { info: { gold }, inventory });
        // Sends a packet; what the player is told: notices, and which other messages.
        p.does = (...message) => {
            const queue = w.map.entities.broadcaster.packets.get(p.id);
            queue.length = 0;
            p.connection.receive(message);
            return queue.filter((m) => m[0] !== M.WC_AUCTIONOPEN).map((m) =>
                m[0] === M.WC_NOTIFY ? m.slice(2).join(' ') : m[0] === M.WC_ITEMSLOT ? 'slot' : m[0] === M.WC_GOLD ? 'gold' : m[0]);
        };
        p.has = (kind) => p.items.inventory.hasItemCount(kind);
        return p;
    };
    return { ...w, join };
}

const flask = ItemTypes.KindData[FLASK].name;
const sword = ItemTypes.KindData[SWORD].name;

test('buying charges the price and gives the item', (t) => {
    const { join } = setup(t);
    const p = join('Hero', 2150);
    assert.deepEqual(p.does(M.CW_STOREBUY, 1, FLASK, 1), ['slot', 'gold', 'GOLD_REMOVED 100', 'SHOP_BUY ' + flask]);
    assert.deepEqual([p.items.gold[0], p.has(FLASK)], [2050, 10]);
    assert.deepEqual(p.does(M.CW_STOREBUY, 3, SWORD, 1), ['slot', 'gold', 'GOLD_REMOVED 2000', 'SHOP_BUY ' + sword]);
    assert.deepEqual(p.does(M.CW_STOREBUY, 1, FLASK, 1), ['SHOP_NOGOLD']);
    assert.deepEqual([p.items.gold[0], p.has(FLASK), p.has(SWORD)], [50, 10, 1]);
});

test('nothing is charged when there is no room for what is bought', (t) => {
    const { join } = setup(t);
    const p = join('Hero', 5000, full(SWORD));
    assert.deepEqual(p.does(M.CW_STOREBUY, 3, SWORD, 1), ['SHOP_NOSPACE']);
    assert.deepEqual(p.does(M.CW_STOREBUY, 1, FLASK, 1), ['INVENTORY_FULL']);
    assert.equal(p.items.gold[0], 5000);
    // ...but a stack with room for it will do
    const some = full(SWORD);
    some[7] = item(7, FLASK, 90);
    const q = join('Other', 5000, some);
    assert.deepEqual(q.does(M.CW_STOREBUY, 1, FLASK, 1), ['slot', 'gold', 'GOLD_REMOVED 100', 'SHOP_BUY ' + flask]);
    assert.deepEqual(q.does(M.CW_STOREBUY, 1, FLASK, 1), ['INVENTORY_FULL']);
    assert.deepEqual([q.items.gold[0], q.has(FLASK)], [4900, 100]);
});

test('selling takes the item and pays for it', (t) => {
    const { join } = setup(t);
    const p = join('Hero', 0, [item(0, SWORD), item(1, FLASK, 5)]);
    assert.deepEqual(p.does(M.CW_STORESELL, 0, 0), ['slot', 'gold', 'GOLD_ADDED 200', 'SHOP_SOLD ' + sword]);
    assert.deepEqual(p.does(M.CW_STORESELL, 0, 0), []);
    assert.deepEqual(p.does(M.CW_STORESELL, 0, 1), []);
    assert.deepEqual([p.items.gold[0], p.has(SWORD), p.has(FLASK)], [200, 0, 5]);
});

test('crafting charges gold and ingredients, or nothing', (t) => {
    const { join } = setup(t);
    const id = ItemData.CraftData.findIndex((c) => c.o === SWORD);
    const parts = ItemData.CraftData[id].i;
    const price = ItemTypes.getCraftPrice(SWORD);
    const inventory = parts.map(([kind, count], slot) => item(slot, kind, count + 1));
    const p = join('Hero', price + 1, inventory);
    const told = p.does(M.CW_CRAFT, id, 1);
    assert.deepEqual(told.filter((m) => m !== 'slot'), ['gold', 'GOLD_REMOVED ' + price, 'SHOP_BUY ' + sword]);
    assert.deepEqual([p.items.gold[0], p.has(SWORD), ...parts.map(([k]) => p.has(k))], [1, 1, ...parts.map(() => 1)]);
    assert.deepEqual(p.does(M.CW_CRAFT, id, 1), ['SHOP_NOGOLD']);

    const q = join('Other', price, inventory.slice(1));
    assert.deepEqual(q.does(M.CW_CRAFT, id, 1), ['SHOP_NOCRAFTITEMS']);
    const packed = full(SWORD);
    inventory.forEach((part) => (packed[part.slot] = part));
    const r = join('Third', price, packed);
    assert.deepEqual(r.does(M.CW_CRAFT, id, 1), ['SHOP_NOSPACE']);
    assert.deepEqual([q.items.gold[0], r.items.gold[0]], [price, price]);
    for (const part of inventory) assert.equal(r.has(part.kind), part.count);
});

test('a repair costs gold and 50 of the maximum durability', (t) => {
    const { join } = setup(t);
    const p = join('Hero', 5000, [item(0, SWORD, 1, 450)]);
    const it = p.items.inventory.rooms[0];
    const price = ItemTypes.getRepairPrice(it);
    assert.deepEqual(p.does(M.CW_STORE_MODITEM, 0, 0, 0), ['gold', 'GOLD_REMOVED ' + price, 'slot', 'SHOP_REPAIRED ' + sword]);
    assert.deepEqual([p.items.gold[0], it.itemDurability, it.itemDurabilityMax], [5000 - price, 850, 850]);
    assert.deepEqual(p.does(M.CW_STORE_MODITEM, 0, 0, 0), []); // nothing to repair
    it.itemDurability = 1;
    p.items.gold[0] = 1;
    assert.deepEqual(p.does(M.CW_STORE_MODITEM, 0, 0, 0), ['SHOP_NOGOLD']);
    assert.deepEqual([p.items.gold[0], it.itemDurability, it.itemDurabilityMax], [1, 1, 850]);
    // worn out: it is gone
    it.itemDurabilityMax = 50;
    p.items.gold[0] = 5000;
    assert.deepEqual(p.does(M.CW_STORE_MODITEM, 0, 0, 0), ['slot', 'slot']);
    assert.deepEqual([p.items.gold[0], p.has(SWORD)], [5000, 0]);
});

test('an enchant costs gold and adds a level, up to the cap', (t) => {
    const { join } = setup(t);
    const p = join('Hero', 1e9, [item(0, SWORD, 1), item(1, SWORD, 24)]);
    const it = p.items.inventory.rooms[0];
    const price = ItemTypes.getEnchantPrice(it);
    assert.deepEqual(p.does(M.CW_STORE_MODITEM, 1, 0, 0), ['gold', 'GOLD_REMOVED ' + price, 'slot', 'SHOP_ENCHANTED ' + sword]);
    assert.deepEqual([p.items.gold[0], it.itemNumber, it.itemExperience], [1e9 - price, 2, ItemTypes.itemExpForLevel[1]]);
    assert.deepEqual(p.does(M.CW_STORE_MODITEM, 1, 0, 1), []);
    p.items.gold[0] = 1;
    assert.deepEqual(p.does(M.CW_STORE_MODITEM, 1, 0, 0), ['SHOP_NOGOLD']);
    assert.deepEqual([p.items.gold[0], it.itemNumber, p.items.inventory.rooms[1].itemNumber], [1, 2, 24]);
});

test('an auction sale moves the item to the buyer and the gold to the seller', (t) => {
    const { world, sent, join } = setup(t);
    const [seller, buyer] = [join('Seller', 0, [item(0, SWORD, 3), item(1, SWORD, 4)]), join('Buyer', 1000)];
    const listed = () => world.auction.auctions.filter(Boolean).length;
    assert.deepEqual(seller.does(M.CW_AUCTIONSELL, 0, 600), ['slot', 'AUCTION_ADDED']);
    seller.does(M.CW_AUCTIONSELL, 1, 600);
    assert.deepEqual([listed(), seller.has(SWORD)], [2, 0]);

    // never shown the list
    assert.deepEqual(buyer.does(M.CW_AUCTIONBUY, 0, 2), ['SHOP_MISMATCH ' + sword]);
    assert.deepEqual(buyer.does(M.CW_AUCTIONBUY, 0, 2), ['slot', 'gold', 'GOLD_REMOVED 600', 'SHOP_BUY ' + sword]);
    assert.deepEqual([buyer.items.gold[0], seller.items.gold[0], buyer.has(SWORD), listed()], [400, 600, 3, 1]);
    assert.deepEqual(buyer.does(M.CW_AUCTIONBUY, 1, 2), ['SHOP_NOGOLD']);

    // the seller can take back what is left, and isn't there for the next sale
    assert.deepEqual(seller.does(M.CW_AUCTIONBUY, 1, 0), []);
    assert.deepEqual(seller.does(M.CW_AUCTIONDELETE, 1, 0), ['slot', 'SHOP_REMOVED ' + sword]);
    assert.deepEqual([listed(), seller.has(SWORD)], [0, 4]);
    seller.does(M.CW_AUCTIONSELL, 0, 300);
    seller.connection.drop();
    buyer.does(M.CW_AUCTIONOPEN, 2);
    buyer.does(M.CW_AUCTIONBUY, 2, 2);
    assert.deepEqual([buyer.items.gold[0], listed()], [100, 0]);
    assert.deepEqual(sent.filter((m) => m[0] === Types.UserMessages.WU_ADD_PLAYER_GOLD), [[Types.UserMessages.WU_ADD_PLAYER_GOLD, 'Seller', 300]]);
});

test('an auction buyer without room pays nothing', (t) => {
    const { world, join } = setup(t);
    const [seller, buyer] = [join('Seller', 0, [item(0, SWORD)]), join('Buyer', 1000, full(SWORD))];
    seller.does(M.CW_AUCTIONSELL, 0, 600);
    buyer.does(M.CW_AUCTIONOPEN, 2);
    assert.deepEqual(buyer.does(M.CW_AUCTIONBUY, 0, 2), ['SHOP_NOSPACE']);
    assert.deepEqual([buyer.items.gold[0], seller.items.gold[0], world.auction.auctions.length], [1000, 0, 1]);
});

test('a trade that falls through leaves the gold and says nothing about it', (t) => {
    const { map, join } = setup(t);
    const p = join('Hero', 500, [item(0, FLASK, 5)]);
    const queue = map.entities.broadcaster.packets.get(p.id);
    queue.length = 0;
    const offer = (more) => trade(p, { price: 100, ingredients: [[FLASK, 2]], give: () => true, ...more });
    assert.equal(offer({ give: () => false }), false);
    assert.throws(() => offer({ give: () => { throw new Error('broken'); } }), /broken/);
    for (const price of [NaN, -1, undefined, Infinity]) assert.equal(offer({ price }), false);
    assert.deepEqual([p.items.gold[0], p.has(FLASK), queue.length], [500, 5, 0]);
    // the gold is already gone while the goods are handed over
    assert.equal(offer({ give: () => assert.equal(p.items.gold[0], 400) }), true);
    assert.deepEqual([p.items.gold[0], p.has(FLASK)], [400, 3]);
});

test('the auction list still comes when asked for on the last steps to the NPC', async (t) => {
    const { join } = setup(t);
    const lists = (p) => {
        let count = 0;
        const list = p.world.auction.list;
        t.mock.method(p.world.auction, 'list', function (...args) {
            count++;
            return list.apply(this, args);
        });
        return () => count;
    };
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const p = join('Hero', 0);
    const { x, y } = p;
    const listed = lists(p);
    p.isMovingPath = () => true;
    p.setPosition(x + 160, y);
    p.does(M.CW_AUCTIONOPEN, 0);
    assert.equal(listed(), 0, 'not there yet');
    p.setPosition(x, y);
    await wait(120);
    assert.equal(listed(), 1);
    // standing somewhere else: never
    p.isMovingPath = () => false;
    p.setPosition(x + 160, y);
    p.does(M.CW_AUCTIONOPEN, 0);
    await wait(120);
    assert.equal(listed(), 1);
});
