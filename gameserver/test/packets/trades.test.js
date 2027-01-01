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
import AppearanceData from '../../js/data/appearancedata.js';
import ItemRoom from '../../js/items/itemroom.js';
import { trade } from '../../js/packets/trade.js';
import Auction from '../../js/world/auction.js';
import Looks from '../../js/world/looks.js';

const M = Types.Messages;
const FLASK = 34; // 10 for 100 gold
const SWORD = 201; // 2000 gold
const BEGINNER_SWORD = 242;
const BANK = 6, REPAIR = 9, CRAFT = 31, SHOP = 36, ENCHANT = 42, AUCTION = 1, LOOKS = 8;

const item = (slot, kind, count = 1, durability = 900, experience = 0) => ({
    slot, kind, count,
    durability: kind === SWORD ? durability : 0, durabilityMax: kind === SWORD ? 900 : 0, experience
});
const full = (kind) => Array.from({ length: 30 }, (_, i) => item(i, kind, kind === SWORD ? 1 : 100));

function setup(t) {
    const w = makeWorld(t);
    w.world.auction.load([]);
    [BANK, REPAIR, CRAFT, SHOP, ENCHANT, AUCTION, LOOKS].forEach((kind, i) =>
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
    assert.deepEqual(p.does(M.CW_STORESELL, 0, 0), ['slot', 'gold', 'GOLD_ADDED 500', 'SHOP_SOLD ' + sword]);
    assert.deepEqual(p.does(M.CW_STORESELL, 0, 0), []);
    assert.deepEqual(p.does(M.CW_STORESELL, 0, 1), []);
    assert.deepEqual([p.items.gold[0], p.has(SWORD), p.has(FLASK)], [500, 0, 5]);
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
    // the last one it can take: they are told
    it.itemDurabilityMax = 100;
    p.items.gold[0] = 5000;
    assert.deepEqual(p.does(M.CW_STORE_MODITEM, 0, 0, 0).slice(-2), ['SHOP_REPAIRED ' + sword, 'SHOP_TOO_WORN ' + sword]);
    assert.deepEqual([it.itemDurability, it.itemDurabilityMax], [50, 50]);
    it.itemDurability = 1;
    // worn out: refused, and nothing is taken
    it.itemDurabilityMax = 50;
    p.items.gold[0] = 5000;
    assert.deepEqual(p.does(M.CW_STORE_MODITEM, 0, 0, 0), ['SHOP_TOO_WORN ' + sword]);
    assert.deepEqual([p.items.gold[0], p.has(SWORD), it.itemDurability], [5000, 1, 1]);
});

test('worn gear is sold and listed itself, not what the bag has in that slot', (t) => {
    const { world, join } = setup(t);
    const [p, buyer] = [join('Hero', 0, [item(4, FLASK, 7)]), join('Buyer', 5000)];
    const wear = (slot, kind) => (p.items.equipment.rooms[slot] = new ItemRoom([kind, 2, 900, 900, 0]));
    const worn = () => p.items.equipment.rooms.map((r) => r && r.itemKind);
    let shown = 0;
    p.broadcastSprites = () => shown++;

    const price = ItemTypes.getEnchantSellPrice(wear(4, SWORD));
    assert.deepEqual(p.does(M.CW_STORESELL, 2, 4), ['slot', 'gold', 'GOLD_ADDED ' + price, 'SHOP_SOLD ' + sword]);
    assert.deepEqual([worn(), p.has(FLASK), p.items.gold[0], shown], [[null, null, null, null, null], 7, price, 1]);
    assert.deepEqual(p.does(M.CW_STORESELL, 2, 4), []);

    wear(4, SWORD);
    assert.deepEqual(p.does(M.CW_AUCTIONSELL, 4, 600, 2), ['slot', 'AUCTION_ADDED']);
    assert.deepEqual([worn()[4], p.has(FLASK), shown], [null, 7, 2]);
    buyer.does(M.CW_AUCTIONBUY, 0, 2);
    buyer.does(M.CW_AUCTIONBUY, 0, 2);
    assert.deepEqual([buyer.has(SWORD), p.items.gold[0]], [2, price + 600]);

    // armor is not in anyone's hand; the bank is not for sale from here
    wear(1, 124);
    p.does(M.CW_STORESELL, 2, 1);
    assert.deepEqual([worn()[1], shown], [null, 2]);
    p.items.itemStore[1].rooms[0] = new ItemRoom([SWORD, 1, 900, 900, 0]);
    p.does(M.CW_STORESELL, 1, 0);
    p.does(M.CW_AUCTIONSELL, 0, 600, 1);
    assert.ok(p.items.itemStore[1].rooms[0]);
    assert.equal(world.auction.auctions.filter(Boolean).length, 0);
});

test('worn gear is repaired and enchanted itself, not what the bag has in that slot', (t) => {
    const { join } = setup(t);
    const p = join('Hero', 1e8, [item(4, SWORD, 1, 100), item(1, SWORD, 1, 100)]);
    const worn = p.items.equipment.rooms;
    worn[4] = new ItemRoom([SWORD, 2, 300, 900, ItemTypes.itemExpForLevel[1]]);
    worn[1] = new ItemRoom([124, 1, 300, 900, 0]);
    for (const slot of [4, 1]) {
        const { itemNumber } = worn[slot];
        let gold = p.items.gold[0];
        const repair = ItemTypes.getRepairPrice(worn[slot]);
        assert.equal(p.does(M.CW_STORE_MODITEM, 0, 2, slot).length, 4);
        assert.deepEqual([worn[slot].itemDurability, worn[slot].itemDurabilityMax, p.items.gold[0]], [850, 850, gold - repair]);
        gold = p.items.gold[0];
        const enchant = ItemTypes.getEnchantPrice(worn[slot]);
        assert.equal(p.does(M.CW_STORE_MODITEM, 1, 2, slot).length, 4);
        assert.deepEqual([worn[slot].itemNumber, p.items.gold[0]], [itemNumber + 1, gold - enchant]);
        const bag = p.items.inventory.rooms[slot];
        assert.deepEqual([bag.itemNumber, bag.itemDurability, bag.itemDurabilityMax], [1, 100, 900]);
    }
});

test('worn gear can be dropped, and is what lies on the ground', (t) => {
    const { map, join } = setup(t);
    const p = join('Hero', 0, [item(4, FLASK, 7)]);
    let shown = 0;
    p.broadcastSprites = () => shown++;
    p.items.equipment.rooms[4] = new ItemRoom([SWORD, 3, 800, 850, 60]);
    p.does(M.CW_ITEMSLOT, 2, 2, 4, 1);
    assert.deepEqual([p.items.equipment.rooms[4], p.has(FLASK), shown], [null, 7, 1]);
    const [dropped, more] = [...map.entities.items.values()];
    assert.equal(more, undefined);
    const { itemKind, itemNumber, itemDurability, itemDurabilityMax, itemExperience } = dropped.room;
    assert.deepEqual([itemKind, itemNumber, itemDurability, itemDurabilityMax, itemExperience], [SWORD, 3, 800, 850, 60]);
    p.does(M.CW_ITEMSLOT, 2, 2, 4, 1); // nothing there now
    assert.equal(map.entities.items.size, 1);
    p.does(M.CW_LOOT, dropped.id, dropped.x, dropped.y);
    assert.equal(p.has(SWORD), 3);
});

test('an item is worth more with every level, also the highest', () => {
    const at = (level, durability = 900) => ({
        itemKind: BEGINNER_SWORD, itemNumber: level, itemDurability: durability, itemDurabilityMax: 900,
        itemExperience: ItemTypes.itemExpForLevel[level - 1]
    });
    for (let level = 2; level <= 30; level++) {
        assert.ok(ItemTypes.getEnchantSellPrice(at(level)) > ItemTypes.getEnchantSellPrice(at(level - 1)), 'sell +' + level);
        assert.ok(ItemTypes.getRepairPrice(at(level, 1)) > ItemTypes.getRepairPrice(at(level - 1, 1)), 'repair +' + level);
        if (level < 24) assert.ok(ItemTypes.getEnchantPrice(at(level)) > ItemTypes.getEnchantPrice(at(level - 1)), 'enchant +' + level);
    }
    assert.ok(Number.isNaN(ItemTypes.getEnchantPrice(at(24))));
});

const gearKinds = () =>
    Object.keys(ItemTypes.KindData).map(Number).filter((k) => ItemTypes.isEquipment(k) && !ItemTypes.KindData[k].legacy);
const gear = (itemKind, level, itemDurability = 900, itemDurabilityMax = 900) => ({
    itemKind, itemNumber: level, itemDurability, itemDurabilityMax, itemExperience: ItemTypes.itemExpForLevel[level - 1]
});

test('no gold is made by buying, crafting, enchanting or repairing gear to sell it', () => {
    const sell = ItemTypes.getEnchantSellPrice;
    for (const kind of gearKinds()) {
        const name = ItemTypes.getName(kind);
        assert.ok(sell(gear(kind, 1)) <= ItemTypes.getCraftPrice(kind), name + ' crafted');
        for (let level = 1; level <= 30; level++) {
            const at = gear(kind, level);
            if (level < 24)
                assert.ok(sell(gear(kind, level + 1)) - sell(at) < ItemTypes.getEnchantPrice(at), name + ' enchanted from ' + level);
            for (const max of [900, 500, 100])
                for (const left of [0, 1, max >> 1, max - 1]) {
                    const worn = gear(kind, level, left, max);
                    const repaired = gear(kind, level, max - ItemTypes.REPAIR_WEAR, max - ItemTypes.REPAIR_WEAR);
                    assert.ok(sell(repaired) - ItemTypes.getRepairPrice(worn) <= sell(worn), name + ' repaired, level ' + level);
                }
        }
    }
});

test('the shop pays a quarter of what gear is worth, half is suggested at the auction', () => {
    const sell = ItemTypes.getEnchantSellPrice, auction = ItemTypes.getAuctionPrice;
    const buy = ItemTypes.getBuyPrice(SWORD);
    assert.deepEqual([sell(gear(SWORD, 1)), auction(gear(SWORD, 1))], [buy / 4, buy / 2]);
    // with what its levels cost, bought one by one
    let value = buy;
    for (let level = 1; level < 10; level++) value += ItemTypes.getEnchantPrice(gear(SWORD, level));
    assert.deepEqual([sell(gear(SWORD, 10)), auction(gear(SWORD, 10))], [Math.floor(value / 4), Math.floor(value / 2)]);
    // both go down with the maximum durability
    assert.deepEqual([sell(gear(SWORD, 10, 450, 450)), auction(gear(SWORD, 10, 450, 450))], [Math.floor(value / 8), Math.floor(value / 4)]);
    // what is to be repaired comes off the shop's price only
    const worn = gear(SWORD, 10, 300);
    assert.ok(Math.abs(sell(worn) - (Math.floor(value / 4) - ItemTypes.getRepairPrice(worn))) <= 1);
    assert.equal(auction(worn), Math.floor(value / 2));
});

test('an armor level costs half as much as that of a weapon with the same price', () => {
    const kindOf = (type, modifier) =>
        gearKinds().find((k) => ItemTypes.KindData[k].type === type && ItemTypes.KindData[k].modifier === modifier);
    const [sword, chest] = [kindOf('sword', 40), kindOf('chest', 40)];
    assert.equal(ItemTypes.getBuyPrice(chest), ItemTypes.getBuyPrice(sword));
    for (const level of [1, 10, 23])
        assert.equal(ItemTypes.getEnchantPrice(gear(chest, level)), ItemTypes.getEnchantPrice(gear(sword, level)) / 2);
});

test('prices keep step with the gold monsters drop', () => {
    for (const kind of gearKinds()) {
        const { level, modifier } = ItemTypes.KindData[kind];
        if (level < 10 || level > 50) continue;
        // in monsters of the level the item is for (MobCombat.dropGold()); armor's
        // levels are priced at half, as it gains experience twice as fast
        const kills = (price) => (price / (level * 2.5)) * (ItemTypes.isArmor(kind) ? 2 : 1);
        const name = ItemTypes.getName(kind) + ' (' + modifier + '): ';
        const [enchant, sale, repair] = [
            kills(ItemTypes.getEnchantPrice(gear(kind, 10))),
            kills(ItemTypes.getEnchantSellPrice(gear(kind, 20))),
            kills(ItemTypes.getRepairPrice(gear(kind, 20, 0)))
        ];
        assert.ok(enchant > 75 && enchant < 300, name + 'level 10 to 11 costs ' + enchant + ' kills');
        assert.ok(sale > 400 && sale < 1200, name + 'level 20 sells for ' + sale + ' kills');
        // it takes 900 kills to wear out
        assert.ok(repair < 75, name + 'a repair at level 20 costs ' + repair + ' kills');
    }
});

test('gold a seller has no room for goes to their bank, then waits for them', (t) => {
    const { sent, join } = setup(t);
    const MAX = 999999999;
    const [seller, buyer] = [join('Seller', MAX - 100, [item(0, SWORD, 3), item(1, SWORD, 4)]), join('Buyer', 5000)];
    seller.does(M.CW_AUCTIONSELL, 0, 600);
    seller.does(M.CW_AUCTIONSELL, 1, 600);
    buyer.does(M.CW_AUCTIONBUY, 0, 2);
    buyer.does(M.CW_AUCTIONBUY, 0, 2);
    assert.deepEqual(seller.items.gold, [MAX, 500]);

    seller.items.gold[1] = MAX - 200;
    const before = sent.length;
    buyer.does(M.CW_AUCTIONBUY, 1, 2);
    buyer.does(M.CW_AUCTIONBUY, 0, 2);
    assert.deepEqual(seller.items.gold, [MAX, MAX]);
    const kept = JSON.stringify(sent.slice(before));
    assert.match(kept, /"Seller",400/);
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

test('asking for the auction list over and over gets it only so often', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1760000000000 });
    const { world, join } = setup(t);
    const p = join('Hero');
    const sent = [];
    const list = world.auction.list;
    t.mock.method(world.auction, 'list', function (player, type) {
        sent.push(type);
        return list.call(this, player, type);
    });
    for (let i = 0; i < 50; i++) p.does(M.CW_AUCTIONOPEN, 2);
    p.does(M.CW_AUCTIONOPEN, 1);
    const atOnce = sent.length;
    assert.ok(atOnce >= 3 && atOnce <= 6, atOnce + ' at once');
    // then the tab asked for last, once
    t.mock.timers.tick(3000);
    assert.deepEqual(sent.slice(atOnce), [1]);
    // a player who waits is answered right away
    t.mock.timers.tick(5000);
    p.does(M.CW_AUCTIONOPEN, 0);
    assert.equal(sent.at(-1), 0);
    // a long list takes longer
    world.auction.list.mock.mockImplementation((player, type) => sent.push(type) && 9999);
    t.mock.timers.tick(10000);
    sent.length = 0;
    for (let ms = 0; ms < 60000; ms += 100) {
        p.does(M.CW_AUCTIONOPEN, 2);
        t.mock.timers.tick(100);
    }
    assert.ok(sent.length >= 15 && sent.length <= 25, sent.length + ' in a minute');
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

test('an auction price has a limit', (t) => {
    const { world, join } = setup(t);
    const seller = join('Seller', 0, [item(0, SWORD, 3), item(1, SWORD, 4)]);
    const listed = () => world.auction.auctions.filter(Boolean).length;
    seller.does(M.CW_AUCTIONSELL, 0, 100000000);
    assert.equal(listed(), 0);
    assert.ok(!seller.connection.gone);
    seller.does(M.CW_AUCTIONSELL, 0, 99999999);
    assert.equal(listed(), 1);
});

test('burgers are no longer sold, and those in the bag stay and heal', (t) => {
    const { join } = setup(t);
    const BURGER = 35;
    const p = join('Hero', 5000, [item(0, BURGER, 3)]);
    assert.ok(!ItemTypes.Store.getItems(1, 1, 100).some((it) => Number(it.kind) === BURGER));
    assert.ok(ItemTypes.Store.getItems(1, 1, 100).some((it) => Number(it.kind) === FLASK));
    // bought anyway
    assert.deepEqual(p.does(M.CW_STOREBUY, 1, BURGER, 10), []);
    assert.deepEqual([p.items.gold[0], p.has(BURGER)], [5000, 3]);
    const eat = () => p.does(M.CW_ITEMSLOT, 0, 0, 0, 1);
    eat(); // not hurt
    assert.equal(p.has(BURGER), 3);
    p.stats.hp = 1;
    eat();
    assert.deepEqual([p.stats.hp, p.has(BURGER)], [Math.min(501, p.stats.hpMax), 2]);
});

test('nothing can be auctioned before the saved listings have arrived', (t) => {
    const { world, join } = setup(t);
    world.auction = new Auction(world);
    const p = join('Hero', 0, [item(0, SWORD)]);
    assert.deepEqual(p.does(M.CW_AUCTIONSELL, 0, 50, 0),
        ['ADMIN_MESSAGE The auction is still loading, try again in a moment.']);
    assert.equal(p.has(SWORD), 1);
    const saved = { kind: SWORD, count: 1, durability: 900, durabilityMax: 900, experience: 0 };
    world.auction.load([{ seller: 'Other', price: 5, item: saved }]);
    p.does(M.CW_AUCTIONSELL, 0, 50, 0);
    assert.deepEqual(world.auction.auctions.map((a) => a.playerName), ['Other', 'Hero']);
    assert.equal(p.has(SWORD), 0);
});

test('no look can be bought before the saved prices have arrived', (t) => {
    const { world, join } = setup(t);
    world.looks = new Looks();
    const p = join('Hero', 0);
    p.user.gems = 1000;
    const look = AppearanceData.Data.findIndex((d, i) => d && d.type === 'armor' && p.user.looks[i] !== 1);
    assert.deepEqual(p.does(M.CW_APPEARANCEUNLOCK, look, 500),
        ['ADMIN_MESSAGE The prices are still loading, try again in a moment.']);
    assert.deepEqual([p.user.gems, p.user.looks[look] === 1], [1000, false]);
    world.looks.load([]);
    p.does(M.CW_APPEARANCEUNLOCK, look, 500);
    assert.deepEqual([p.user.gems, p.user.looks[look] === 1], [500, true]);
});

test('the shop has no gear that nobody can wear', (t) => {
    const { join } = setup(t);
    const DREAM_SWORD = 205, LAST_SWORD = 204; // levels 60 and 50
    assert.deepEqual([DREAM_SWORD, LAST_SWORD].map((k) => ItemTypes.KindData[k].level), [60, 50]);
    const p = join('Hero', 100000);
    assert.deepEqual(p.does(M.CW_STOREBUY, 3, DREAM_SWORD, 1), []);
    assert.deepEqual([p.items.gold[0], p.has(DREAM_SWORD)], [100000, 0]);
    p.does(M.CW_STOREBUY, 3, LAST_SWORD, 1);
    assert.equal(p.has(LAST_SWORD), 1);
    for (const type of [2, 3]) {
        const levels = ItemTypes.Store.getItems(type, 1, 100).map((i) => i.rank);
        assert.ok(levels.length > 0 && Math.max(...levels) <= Types.MAX_LEVEL);
    }
});
