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

// The gamepad's buttons (js/gamepad/gamepadbuttons*.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anything } from '../helpers/browser.js';

let showing = new Set();
let clicked = [];
const elements = new Map();
globalThis.$ = Object.assign((selector) => {
    if (!elements.has(selector)) {
        const el = anything();
        el.selector = selector;
        el.is = (what) => what === ':visible' && showing.has(selector);
        el.trigger = () => void clicked.push(selector);
        elements.set(selector, el);
    }
    return elements.get(selector);
}, globalThis.$);

const on = {};
const off = {};
globalThis.PxGamepad = class {
    start() {}
    getGamepad() {
        return null;
    }
    buttonOn(name, fn) {
        on[name] = fn;
    }
    buttonOff(name, fn) {
        off[name] = fn;
    }
};

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: Gamepad } = await import('../../js/gamepad/gamepad.js');

function setup(...windows) {
    const closed = { visible: false };
    setGame({
        storeDialog: closed, auctionDialog: closed, appearanceDialog: closed, craftDialog: closed, bankDialog: closed,
        inventoryDialog: { selectedItem: -1 }
    });
    showing = new Set(windows);
    clicked = [];
    return new Gamepad({});
}

test('a shortcut can be pressed in the inventory, to put the picked item on it', () => {
    setup('#allinventorywindow');
    on.leftTop();
    on.a();
    off.leftTop();
    on.rightTop();
    on.b();
    off.rightTop();
    assert.deepEqual(clicked, ['#scbackground0', '#scbackground5']);
});

test('the d-pad goes the way of the button still held', () => {
    const pad = setup();
    const way = () => [pad.dpadX, pad.dpadY];
    on.dpadUp();
    assert.deepEqual(way(), [0, -1]);
    on.dpadRight(); // rolled on to the next
    off.dpadUp();
    assert.deepEqual(way(), [1, 0]);
    on.dpadDown(); // tapped another
    off.dpadDown();
    assert.deepEqual(way(), [1, 0]);
    off.dpadRight();
    assert.deepEqual(way(), [0, 0]);
});

test('nothing stays selected once it is let go of', () => {
    const pad = setup();
    pad.setSelectedItem(globalThis.$('#skill0'));
    pad.setSelectedItem(null);
    assert.equal(pad.selectedItem, null);
});
