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
