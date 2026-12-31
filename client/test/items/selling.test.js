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
const { default: Types } = await import('../../shared/js/gametypes.js');
const { default: ItemTypes } = await import('../../shared/js/itemtypes.js');
const { ItemRoom } = await import('../../js/entity/item.js');
const { default: InventoryDialog } = await import('../../js/inventory/inventorydialog.js');

const kinds = Object.keys(ItemTypes.KindData).map(Number);
const SWORD = kinds.find((kind) => ItemTypes.isWeapon(kind) && ItemTypes.getEnchantSellPrice(new ItemRoom(0, kind, 1, 900, 900, 0)) > 0);
const POTION = kinds.find((kind) => ItemTypes.isConsumableItem(kind));

// The shop's sell window, with `item` in the bag. answer: what the player says,
// and does meanwhile.
function sell(item, answer) {
    const sent = [], asked = [];
    const rooms = { [item.slot]: item };
    const game = {
        ready: true,
        renderer: anything(),
        inventory: { rooms },
        equipment: { rooms: {} },
        inventoryMode: Types.InventoryMode.MODE_SELL,
        client: { sendStoreSell: (...args) => sent.push(args) },
        confirmDialog: { confirm: (question, reply) => (asked.push(question), reply(answer(rooms))) }
    };
    setGame(game);
    const dialog = new InventoryDialog();
    dialog.activateItem(0, item.slot, item);
    return { sent, asked };
}

test('an item is only sold after a yes', () => {
    const sword = new ItemRoom(3, SWORD, 1, 900, 900, 0);
    const question = 'Sell ' + ItemTypes.KindData[SWORD].name + ' for ' + ItemTypes.getEnchantSellPrice(sword) + ' gold?';
    assert.deepEqual(sell(sword, () => false), { sent: [], asked: [question] });
    assert.deepEqual(sell(sword, () => true), { sent: [[0, 3]], asked: [question] });
});

test('nor is another item that has come in its place', () => {
    const swap = (rooms) => {
        rooms[3] = new ItemRoom(3, SWORD + 1, 1, 900, 900, 0);
        return true;
    };
    assert.deepEqual(sell(new ItemRoom(3, SWORD, 1, 900, 900, 0), swap).sent, []);
});

test('the shop takes no potions, so it does not ask', () => {
    assert.deepEqual(sell(new ItemRoom(3, POTION, 5, 0, 0, 0), () => true), { sent: [], asked: [] });
});
