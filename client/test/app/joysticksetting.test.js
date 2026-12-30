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

// The settings window's buttons: click(selector) presses one.
const handlers = {};
const active = new Set();
globalThis.$ = Object.assign((selector) => {
    const el = anything();
    selector = selector.selector || selector; // $(this)
    el.click = (fn) => void (handlers[selector] = fn.bind({ selector }));
    el.hasClass = (name) => active.has(selector);
    el.addClass = () => active.add(selector);
    el.removeClass = () => active.delete(selector);
    return el;
}, globalThis.$);
globalThis.localforage = { getItem: (key, fn) => fn(null, null), setItem() {} };

let onPage = 0;
globalThis.VirtualJoystick = class {
    constructor() {
        onPage++;
    }
    destroy() {
        onPage--;
    }
};

await import('../../js/home.js');
const { setApp } = await import('../../js/context.js');
const { default: SettingsHandler } = await import('../../js/dialog/settingshandler.js');

test('turning the joystick off takes it off the page', () => {
    setApp({ chatBox: { showLog() {} } });
    const game = { resize() {} };
    new SettingsHandler(game);
    assert.equal(onPage, 0);
    for (const on of [true, false, true, false, true]) {
        handlers['#buttonjoystick']();
        assert.equal(game.usejoystick, on);
        assert.equal(!!game.joystick, on);
        assert.equal(onPage, on ? 1 : 0);
    }
});
