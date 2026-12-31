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
import '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { ItemRoom } = await import('../../js/entity/item.js');
const { default: ItemTypes } = await import('../../shared/js/itemtypes.js');
const { default: StoreDialog } = await import('../../js/dialog/store/storedialog.js');
const { default: CraftDialog } = await import('../../js/dialog/craft/craftdialog.js');
const { default: AuctionDialog } = await import('../../js/dialog/auction/auctiondialog.js');

// The parts of the game the shop windows use. Returns what they send, and the
// questions they ask, answered with `yes`.
function fakeGame({ gold = 1000000, items = {}, yes = true } = {}) {
    const sent = [];
    const client = new Proxy({}, { get: (_, name) => (...args) => sent.push([name, ...args]) });
    setGame({
        ready: true,
        client,
        player: { gold: [gold, 0] },
        inventory: { hasItems: (kind, count) => (items[kind] || 0) >= count },
        showNotification: (text) => sent.push(['told', ...text]),
        confirmDialog: {
            confirm(question, answer) {
                sent.push(['asked', question]);
                answer(yes);
            }
        }
    });
    return sent;
}

const press = (dialog, row) => {
    const rack = dialog.frame.getActivePage().racks[row];
    rack.press(rack.item);
};

test('the store has something in every tab, each time it opens', () => {
    fakeGame();
    const store = new StoreDialog();
    for (let visit = 0; visit < 2; visit++) {
        store.show();
        for (const [tab, isType] of [ItemTypes.isConsumableItem, ItemTypes.isArmor, ItemTypes.isWeapon].entries()) {
            store.frame.setPageIndex(tab);
            const { items } = store.frame.getActivePage();
            assert.ok(items.length > 0, 'tab ' + tab);
            assert.ok(items.every((item) => isType(item.kind)));
        }
        store.hide();
    }
});

test('buying sends the item on the row, if there is gold for it', () => {
    const sent = fakeGame({ gold: 100 });
    const store = new StoreDialog();
    store.show();
    store.frame.setPageIndex(1);
    const page = store.frame.getActivePage();
    page.setPageIndex(1);
    const dear = page.items.findIndex((item) => item.buyPrice > 100);
    page.setPageIndex(Math.floor(dear / 5));
    press(store, dear % 5);
    page.setPageIndex(0);
    press(store, 0);
    assert.deepEqual(sent, [
        ['told', 'SHOP', 'SHOP_NOGOLD'],
        ['asked', 'Buy ' + ItemTypes.getName(page.items[0].kind) + ' for ' + page.items[0].buyPrice + ' gold?'],
        ['sendStoreBuy', 2, Number(page.items[0].kind), 1]
    ]);
});

test('nothing is bought when the answer is no', () => {
    const sent = fakeGame({ yes: false });
    const store = new StoreDialog();
    store.show();
    press(store, 0);
    assert.deepEqual(sent.map((m) => m[0]), ['asked']);
});

test('crafting needs everything in the recipe', () => {
    const craft = new CraftDialog();
    fakeGame();
    craft.show();
    const { items } = craft.frame.getActivePage();
    const recipe = items[0].craft;
    const all = Object.fromEntries(recipe.i);

    let sent = fakeGame({ items: { ...all, [recipe.i[0][0]]: 0 } });
    press(craft, 0);
    assert.deepEqual(sent.map((m) => m[2]), ['SHOP_MISSINGITEMS', 'SHOP_NOCRAFTITEMS']);

    sent = fakeGame({ items: all });
    press(craft, 0);
    assert.deepEqual(sent, [['sendStoreCraft', recipe.id, 1]]);
});

test('auction listings: only for the open tab, the cheapest of the same item', () => {
    const sent = fakeGame();
    const auction = new AuctionDialog();
    const lot = (index, buy, kind, count = 1) => ({ index, player: 'Ann', buy, item: new ItemRoom(0, kind, count, 900, 900, 0) });
    const shown = () => auction.frame.getActivePage().items.map((item) => item.index);

    auction.setListings(0, [lot(1, 5, 200)]); // closed: nothing happens
    auction.show();
    auction.setListings(0, [lot(1, 90, 200), lot(2, 80, 200)]);
    assert.deepEqual(shown(), [2, 1], 'all of your own');

    auction.frame.setPageIndex(1);
    assert.deepEqual(shown(), [], 'nothing to press until the answer');
    auction.setListings(0, [lot(1, 90, 200)]); // the late answer for the other tab
    assert.deepEqual(shown(), []);
    auction.setListings(1, [lot(3, 90, 100), lot(4, 80, 100), lot(5, 70, 100, 2)]);
    assert.deepEqual(shown(), [4, 5]);
    press(auction, 0);
    assert.deepEqual(sent, [
        ['sendAuctionOpen', 0],
        ['sendAuctionOpen', 1],
        ['asked', 'Buy ' + ItemTypes.getName(100) + ' +1 from Ann for 80 gold?'],
        ['sendAuctionBuy', 4, 1]
    ]);
});
