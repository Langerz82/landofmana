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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../js/data/data.js';
import { ItemTypes } from '../../js/core/common.js';
import ItemRoom from '../../js/items/itemroom.js';
import Inventory from '../../js/items/inventory.js';
import LootManager from '../../js/world/lootmanager.js';
import Auction from '../../js/world/auction.js';
import MapBroadcaster from '../../js/map/mapbroadcaster.js';
import MapEntityFactory from '../../js/map/mapentityfactory.js';
import NpcData from '../../js/data/npcdata.js';
import ShopHandler from '../../js/packets/shophandler.js';
import { CONNECTION_ID_MIN } from '../../shared/server/ids.js';

const kinds = Object.keys(ItemTypes.KindData).map(Number);
const SWORD = kinds.find((k) => ItemTypes.isWeapon(k));
const quiet = (t) => {
    for (const level of ['log', 'info', 'warn', 'error']) t.mock.method(console, level, () => {});
};

test('equipment dropped in PvP keeps its enchant level', () => {
    let dropped;
    const map = { entities: { createItem: (room) => ((dropped = room), { spawn() {} }), sendNeighbours() {} } };
    const inventory = {
        rooms: [new ItemRoom([SWORD, 20, 900, 900, 5000])],
        getRandomItemNumber: () => 0,
        takeOutItems() {}
    };
    new LootManager({}).getPlayerDrop({}, { level: 50, x: 0, y: 0, map, items: { inventory } }, 0);
    assert.equal(dropped.itemNumber, 20);
});

test('entity ids start again below the player ids, skipping those in use', () => {
    const entities = Object.assign(Object.create(MapEntityFactory.prototype), {
        entities: new Map([[101, {}]]), firstDropId: 100, entityCount: CONNECTION_ID_MIN - 2
    });
    assert.deepEqual([entities.nextEntityId(), entities.nextEntityId()], [CONNECTION_ID_MIN - 1, 102]);
});

test('a player who never takes their packets is disconnected', async (t) => {
    quiet(t);
    let disconnects = 0;
    const b = new MapBroadcaster({ server: { socket: { getConnection: () => ({ disconnect: () => disconnects++ }) } } });
    b.registerPlayer(1);
    for (let i = 0; i < 10050; i++) b.sendBroadcast({ serialize: () => [1] });
    await new Promise((r) => setImmediate(r));
    assert.equal(disconnects, 1);
    assert.equal(b.packets.get(1).length, 10000);
});

test('listings already in use are not replaced when the userserver link returns', (t) => {
    quiet(t);
    const saved = [];
    const auction = new Auction({ userServer: { isConnected: () => true, sendAuctionsData: (d) => saved.push(d) } });
    const rec = { seller: 'Hero', price: 5, item: { kind: SWORD, count: 1, durability: 900, durabilityMax: 900, experience: 0 } };
    auction.load([rec]);
    auction.remove(0); // sold while the link was down
    auction.load([rec]);
    assert.equal(auction.auctions.filter(Boolean).length, 0);
    assert.deepEqual(saved, [[]]);
});

test('an auction needs a price of at least 1', (t) => {
    quiet(t);
    const npc = { kind: 1 };
    const added = [];
    const player = {
        sendPlayer() {},
        items: { inventory: { maxNumber: 30, rooms: [new ItemRoom([SWORD, 1])] } },
        isNextTooEntity: () => true
    };
    const world = { auction: { add: (p, item, price) => added.push(price), list() {} } };
    const shop = new ShopHandler({ world, player });
    // every kind of NPC stands next to the player
    player.map = { entities: { npcs: new Map(Array.from({ length: 200 }, (_, kind) => [kind, { ...npc, kind }]).filter(([k]) => k > 0 && NpcData.Kinds[k])) } };
    shop.handleAuctionSell([0, 0]);
    shop.handleAuctionSell([0, 1]);
    assert.deepEqual(added, [1]);
});

test('moving a stack within its own store without a slot keeps it', (t) => {
    quiet(t);
    const kind = kinds.find((k) => ItemTypes.isCraftItem(k));
    const inventory = new Inventory({ sendPlayer() {} }, []);
    const stack = new ItemRoom([kind, 40, 0, 0, 0]);
    inventory.setItem(3, stack);
    // playeritems.js swapItem() with no destination slot
    if (inventory.putItem(stack) !== -1) inventory.setItem(3, null);
    assert.equal(inventory.hasItemCount(kind), 40);
});
