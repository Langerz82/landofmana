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

// The page's elements, by selector: what they were given with data(), and their
// handlers. click(selector) presses one.
const elements = {};
globalThis.$ = Object.assign((key) => {
    if (typeof key !== 'string') return key; // $(this)
    if (elements[key]) return elements[key];
    const el = anything();
    const kept = {}, handlers = {};
    el.data = (name, value) => (value === undefined ? kept[name] : void (kept[name] = value));
    el.off = () => el;
    el.on = (event, fn) => void (handlers[event] = fn);
    el.press = () => handlers.click.call(el, { stopPropagation() {} });
    return (elements[key] = el);
}, globalThis.$);
const click = (selector) => elements[selector].press();

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { ItemRoom } = await import('../../js/entity/item.js');
const { default: ItemTypes } = await import('../../shared/js/itemtypes.js');
const { default: uiState } = await import('../../js/uistate.js');
const { default: BankDialog } = await import('../../js/dialog/bank/bankdialog.js');

test('an item picked in the bank is let go when it closes', () => {
    const game = { ready: false, renderer: anything(), bankHandler: { banks: {} } };
    setGame(game);
    const bank = new BankDialog(game);
    bank.show();
    bank.bankFrame.selectItem(4, true);
    uiState.dragBank = { type: 1, slot: 4, item: { itemNumber: 1 } };
    bank.hide();
    assert.equal(uiState.dragBank, null);
    assert.equal(bank.bankFrame.selectedItem, -1);
});

test('a picked item goes to the slot clicked next, or out when it is the same one', () => {
    const sent = [];
    const kind = Object.keys(ItemTypes.KindData).map(Number).find((k) => ItemTypes.isConsumableItem(k));
    const game = {
        ready: true,
        renderer: anything(),
        bankHandler: { banks: { 4: new ItemRoom(4, kind, 20, 0, 0, 0) } },
        client: { sendItemSlot: (data) => sent.push(data) }
    };
    setGame(game);
    const bank = new BankDialog(game);
    bank.show();
    const slot = (n) => '#bankDialogBank' + n + 'Background';
    click(slot(90)); // empty: nothing to pick
    click(slot(4));
    click(slot(95));
    click(slot(4));
    click(slot(4));
    assert.deepEqual(sent, [[1, 1, 4, 20, 1, 95], [1, 1, 4, 20, 0, -1]]);

    game.bankHandler.banks[4] = null; // taken out
    bank.bankFrame.refresh();
    assert.equal(bank.bankFrame.bankslots[4].item, null);
    click(slot(4));
    assert.equal(sent.length, 2);
    assert.equal(uiState.dragBank, null);
});
