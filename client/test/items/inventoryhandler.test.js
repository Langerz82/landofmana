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
import { anything } from '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: ItemTypes } = await import('../../shared/js/itemtypes.js');
const { default: InventoryHandler } = await import('../../js/inventory/inventoryhandler.js');

const [KIND, OTHER] = Object.keys(ItemTypes.KindData)
    .map(Number)
    .filter((kind) => kind > 0 && kind < 1000 && ItemTypes.KindData[kind]);

const item = (slot, itemKind, itemNumber) => ({ slot, itemKind, itemNumber });

function inventory(...items) {
    const handler = new InventoryHandler(anything());
    handler.setInventory(items);
    return handler;
}

test('an inventory is full only when every slot is taken', () => {
    const handler = inventory(item(0, KIND, 1));
    assert.equal(handler.isInventoryFull(), false, 'slots never used since login are free');
    handler.setInventory(Array.from({ length: handler.maxNumber }, (_, i) => item(i, KIND, 1)));
    assert.equal(handler.isInventoryFull(), true);
    handler.setInventory([item(3, -1, 0)]);
    assert.equal(handler.isInventoryFull(), false, 'slot 3 was emptied');
});

test('items are counted over all their stacks', () => {
    const handler = inventory(item(0, KIND, 3), item(4, OTHER, 9), item(7, KIND, 2));
    assert.equal(handler.getItemTotalCount(KIND), 5);
    assert.equal(handler.hasItems(KIND, 5), true);
    assert.equal(handler.hasItems(KIND, 6), false);
});

test('using up a stack empties its slot', () => {
    const handler = inventory(item(2, KIND, 2));
    handler.decInventory(2);
    assert.equal(handler.rooms[2].itemNumber, 1);
    handler.decInventory(2);
    assert.equal(handler.rooms[2], null);
});

test('splitting or dropping part of a stack asks the server, and leaves the count to it', () => {
    const sent = [];
    setGame({ client: { sendItemSlot: (data) => sent.push(data) } });
    const stack = item(1, KIND, 10);
    const handler = inventory(stack);
    handler.sendSplitItem({ action: 1, type: 0, slot: 1, type2: 0, slot2: 5, item: stack }, 4);
    handler.sendDropItem({ type: 0, slot: 1, item: stack }, 3);
    handler.sendDropItem({ type: 0, slot: 1, item: stack }, 99);
    handler.sendDropItem({ type: 0, slot: 1, item: stack }, 0);
    assert.deepEqual(sent, [[1, 0, 1, 4, 0, 5], [2, 0, 1, 3], [2, 0, 1, 10]]);
    assert.equal(stack.itemNumber, 10);
});

test('a slot that got something else while asking how many is left alone', () => {
    const sent = [];
    setGame({ client: { sendItemSlot: (data) => sent.push(data) } });
    const stack = item(1, KIND, 10);
    const handler = inventory(stack);
    const split = { action: 1, type: 0, slot: 1, type2: 0, slot2: 5, item: stack };
    // (/autopotion drank the last one, and something was picked up)
    handler.setInventory([item(1, OTHER, 7)]);
    handler.sendDropItem({ type: 0, slot: 1, item: stack }, 5);
    handler.sendSplitItem(split, 5);
    handler.setInventory([item(1, -1, 0)]);
    handler.sendDropItem({ type: 0, slot: 1, item: stack }, 5);
    assert.deepEqual(sent, []);
    // Fewer of the same: as many as there are.
    handler.setInventory([item(1, KIND, 4)]);
    handler.sendDropItem({ type: 0, slot: 1, item: stack }, 6);
    handler.sendSplitItem(split, 6);
    assert.deepEqual(sent, [[2, 0, 1, 4], [1, 0, 1, 4, 0, 5]]);
});
