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

// The page: which elements show, and what was clicked.
let showing = new Set();
let clicked = [];
const elements = new Map();
globalThis.$ = Object.assign((selector) => {
    if (!elements.has(selector)) {
        const el = anything();
        el.selector = selector;
        el.is = (what) => what === ':visible' && showing.has(selector);
        el.trigger = (event) => void clicked.push(selector);
        elements.set(selector, el);
    }
    return elements.get(selector);
}, globalThis.$);

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: Gamepad } = await import('../../js/gamepad/gamepad.js');
const { Navigate } = await import('../../js/gamepad/navigate.js');
const { default: uiState } = await import('../../js/uistate.js');
const { runGamepadNavigation } = await import('../../js/gamepad/gamepadnavigation.js');

// A gamepad in a game with one window open: `dialog` of the game's, showing `elements`.
function open(dialog, elements) {
    const game = {};
    for (const name of ['storeDialog', 'auctionDialog', 'appearanceDialog', 'craftDialog', 'bankDialog'])
        game[name] = { visible: name === dialog };
    setGame(game);
    showing = new Set(elements);
    clicked = [];
    const pad = new Gamepad(game);
    const press = (...directions) => {
        for (const d of directions) runGamepadNavigation(pad, d);
        return pad.selectedItem && pad.selectedItem.selector;
    };
    return { pad, press };
}
const tabs = (id, ...shown) => shown.map((i) => `#${id}DialogStore${i}Button`);
const { UP, DOWN, LEFT, RIGHT } = Navigate;

test("the craft window's own tabs, rows and page arrows are used", () => {
    const { press } = open('craftDialog', tabs('craft', 0, 1, 2));
    assert.equal(press(RIGHT), '#craftDialogStore1Button');
    assert.equal(press(RIGHT, RIGHT), '#craftDialogStore2Button'); // the last one
    assert.equal(press(DOWN), '#craftDialogStore0BuyButton');
    assert.equal(press(DOWN), '#craftDialogStore1BuyButton');
    clicked = [];
    press(RIGHT, LEFT);
    assert.deepEqual(clicked, ['#craftPageNavNext', '#craftPageNavPrev']);
    assert.equal(press(UP, UP), '#craftDialogStore2Button');
});

test("a shop's tabs end with SELL, and only those showing are gone through", () => {
    const shop = open('storeDialog', tabs('store', 0, 1, 2, 3));
    shop.press(RIGHT, RIGHT, RIGHT);
    assert.deepEqual(clicked, tabs('store', 1, 2, 3));
    assert.equal(shop.press(DOWN), '#storeDialogStore0BuyButton');

    const looks = open('appearanceDialog', tabs('store', 0, 3));
    looks.press(RIGHT);
    assert.deepEqual(clicked, tabs('store', 3));
});

test('the stats and settings windows stop at their last button', () => {
    const stats = open(null, ['#statsDialog']);
    assert.equal(stats.press(...Array(9).fill(DOWN)), '#charAddLuck');
    assert.equal(stats.press(UP), '#charAddHealth');
    const settings = open(null, ['#settings']);
    assert.equal(settings.press(...Array(9).fill(DOWN)), '#buttonbuttoncolor');
    assert.equal(settings.press(UP), '#buttonmenucolor');
});

test('the on-screen joystick walks without a gamepad, and stops when let go or turned off', () => {
    const { pad } = open(null, []);
    pad.pxgamepad = { getGamepad: () => null };
    const moves = [];
    let held = null;
    const game = {
        storeDialog: {}, bankDialog: {}, auctionDialog: {}, appearanceDialog: {}, craftDialog: {},
        started: true, ready: true, usejoystick: true,
        player: { move: (...args) => moves.push(args) },
        joystick: { isActive: () => held !== null }
    };
    for (const d of ['up', 'down', 'left', 'right']) game.joystick[d] = () => held === d;
    setGame(game);

    pad.interval();
    held = 'right';
    pad.interval();
    pad.interval();
    held = 'down';
    pad.interval();
    held = null;
    pad.interval();
    assert.deepEqual(moves, [[4, true], [4, false], [2, true], [2, false]]);

    held = 'up';
    pad.interval();
    game.usejoystick = false;
    game.joystick = null;
    pad.interval();
    pad.interval();
    assert.deepEqual(moves.slice(4), [[1, true], [1, false]]);
    clearInterval(pad.navInterval);
});

test('the shortcut bar is gone through the way it is laid out', () => {
    const bar = (style) => {
        uiState.shortcutStyle = style;
        const { pad, press } = open(null, []);
        pad.mainButtonsActive = true;
        return press;
    };
    let press = bar('horizontal-asc');
    assert.equal(press(DOWN), '#chatbutton');
    assert.equal(press(RIGHT), '#attack-shortcut');
    assert.equal(press(RIGHT, RIGHT), '#scbackground1');
    assert.equal(press(UP), '#charactermenu');
    press = bar('horizontal-desc');
    assert.equal(press(DOWN, LEFT, LEFT), '#scbackground0');
    press = bar('vertical-desc');
    assert.equal(press(UP), '#chatbutton');
    assert.equal(press(RIGHT, UP), '#scbackground0');
    assert.equal(press(DOWN, DOWN), '#charactermenu');
});

test('the inventory has the equipment above it, and goes round at its edges', () => {
    const { press } = open(null, ['#allinventorywindow']);
    assert.equal(press(RIGHT), '#equipBackground1');
    assert.equal(press(DOWN), '#inventoryitembackground1');
    assert.equal(press(LEFT, LEFT), '#inventoryitembackground4');
    assert.equal(press(UP, UP), '#inventoryitembackground29');
});
