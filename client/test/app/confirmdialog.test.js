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

// The page's two dialogs: click(selector) presses one of their buttons, with
// every handler that was put on it.
const handlers = {};
const click = (selector) => handlers[selector].forEach((fn) => fn({}));
globalThis.$ = Object.assign((selector) => {
    const el = anything();
    el.click = (fn) => void (handlers[selector] ??= []).push(fn);
    return el;
}, globalThis.$);

const YES = '#dialogModalConfirmButton1';
const NO = '#dialogModalConfirmButton2';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: ConfirmDialog } = await import('../../js/dialog/confirmdialog.js');
const { default: NotifyDialog } = await import('../../js/dialog/notifydialog.js');
const { default: AppearanceDialog } = await import('../../js/dialog/appearance/appearancedialog.js');

test('a question is answered once: a later yes is not for an earlier no', () => {
    const sent = [];
    const game = { renderer: { getUiScaleFactor: () => 1 }, client: { sendAppearanceUnlock: (...a) => sent.push(a) } };
    setGame(game);
    const looks = new AppearanceDialog();
    game.confirmDialog = new ConfirmDialog();
    assert.equal(handlers[YES].length, 1); // one dialog on these buttons

    looks.previewed = { index: 78, buyPrice: 500 };
    looks.askUnlock();
    click(NO);
    const repairs = [];
    game.confirmDialog.confirm('Repair it?', (yes) => repairs.push(yes));
    click(YES);
    click(YES);
    assert.deepEqual(sent, []);
    assert.deepEqual(repairs, [true]);
});

test('an answer may ask the next question', () => {
    setGame({ renderer: { getUiScaleFactor: () => 1 } });
    handlers[YES] = [];
    const dialog = new ConfirmDialog();
    const got = [];
    dialog.confirm('First?', () => dialog.confirm('Second?', (yes) => got.push(yes)));
    click(YES);
    assert.equal(dialog.visible, true);
    click(YES);
    assert.deepEqual(got, [true]);
    assert.equal(dialog.visible, false);
});

test('a notice is closed once', () => {
    setGame({ renderer: { getUiScaleFactor: () => 1 } });
    const dialog = new NotifyDialog();
    let closed = 0;
    dialog.notify('Hello', () => closed++);
    click('#dialogModalNotifyButton1');
    click('#dialogModalNotifyButton1');
    assert.equal(closed, 1);
});
