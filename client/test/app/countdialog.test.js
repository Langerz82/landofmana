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
const { setApp } = await import('../../js/context.js');
const { default: CountDialog } = await import('../../js/app/hud/countdialog.js');
const { default: BankHandler } = await import('../../js/dialog/bank/bankhandler.js');

test('a count dialog passes on a number once, and only from 1 up', () => {
    const got = [];
    const dialog = new CountDialog('drop');
    dialog.accept(5); // nothing asked
    dialog.ask((count) => got.push(count), { count: 10 });
    dialog.accept(5);
    dialog.accept(5); // ACCEPT pressed twice
    for (const bad of [0, -1, NaN]) {
        dialog.ask((count) => got.push(count));
        dialog.accept(bad);
    }
    assert.deepEqual(got, [5]);
});

test("moving gold never sends more than there is, and closes with the bank's window", () => {
    const sent = [];
    const moveDialog = new CountDialog('drop');
    setApp({ moveDialog });
    const bank = new BankHandler({
        player: { gold: [500, 300] }, // carried, in the bank
        client: { sendGold: (...args) => sent.push(args) }
    });
    for (const ask of ['askDeposit', 'askWithdraw']) {
        for (const count of [200, 9999]) {
            bank[ask]();
            assert.equal(moveDialog.atBank, true);
            moveDialog.accept(count);
        }
    }
    assert.deepEqual(sent, [
        [0, 200, 1],
        [0, 500, 1],
        [1, 200, 0],
        [1, 300, 0]
    ]);

    moveDialog.ask(() => {}); // splitting or dropping items: not the bank's
    assert.equal(moveDialog.atBank, false);
});

test('a count dialog passes on no more than its maximum', () => {
    const got = [];
    const dialog = new CountDialog('auctionSell');
    dialog.ask((count) => got.push(count), { max: 100 });
    dialog.accept(1e30);
    dialog.ask((count) => got.push(count)); // the next question has none
    dialog.accept(500);
    assert.deepEqual(got, [100, 500]);
});
