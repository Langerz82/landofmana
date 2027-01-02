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

// The movement keys (js/main/maininput.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/browser.js';

const listeners = { keydown: [], keyup: [], blur: [] };
globalThis.addEventListener = (type, fn) => listeners[type].push(fn);

await import('../../js/home.js');
const { setApp, setGame } = await import('../../js/context.js');
const { default: Types } = await import('../../shared/js/gametypes.js');
const { installMainInput } = await import('../../js/main/maininput.js');

const { LEFT, RIGHT } = Types.Orientations;

const app = {};
const moves = [];
setApp(app);
setGame({ started: true, mapStatus: 2, player: { move: (...args) => void moves.push(args) } });
// Nothing is open: no window is visible, and the chat line isn't active.
const page = globalThis.$;
globalThis.$ = () =>
    new Proxy({}, { get: (t, key) => (key === 'is' || key === 'hasClass' ? () => false : () => page()) });
installMainInput();

const send = (type, which) => {
    for (const fn of listeners[type]) fn({ which, preventDefault() {}, stopPropagation() {} });
};

test('the keys held are let go when another window gets the keyboard', () => {
    send('keydown', Types.Keys.LEFT);
    assert.deepEqual(moves, [[LEFT, true]]);
    assert.equal(app.anyMoveKeyDown(), true);

    send('blur');
    assert.deepEqual(moves, [[LEFT, true], [LEFT, false]]);
    assert.equal(app.anyMoveKeyDown(), false);
    send('blur'); // nothing held: nothing to stop
    assert.equal(moves.length, 2);

    // Back in the game, the keys work as before.
    send('keydown', Types.Keys.D);
    send('keyup', Types.Keys.D);
    assert.deepEqual(moves.slice(2), [[RIGHT, true], [RIGHT, false]]);
});
