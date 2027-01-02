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

// The two input libraries this project has changed: js/lib/pxgamepad.js and
// js/lib/virtualjoystick.js. They are page scripts, run here in a page of their own.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

function target() {
    const fns = {};
    return {
        style: { transform: '' },
        addEventListener: (type, fn) => void (fns[type] ||= new Set()).add(fn),
        removeEventListener: (type, fn) => void (fns[type] && fns[type].delete(fn)),
        fire: (type, event) => [...(fns[type] || [])].forEach((fn) => fn(event)),
        listening: () => Object.values(fns).reduce((n, set) => n + set.size, 0),
        appendChild() {},
        removeChild() {},
        getContext: () => new Proxy({}, { get: () => () => {}, set: () => true })
    };
}

async function load(file, page) {
    const code = await readFile(new URL('../../js/lib/' + file, import.meta.url), 'utf8');
    vm.runInNewContext(code, page);
    return page;
}

// Chrome: what an event or getGamepads() gives is how the gamepad is then, and stays that way.
const snapshot = (pressed) => ({
    index: 0, id: 'pad', mapping: 'standard', axes: [0, 0, 0, 0], buttons: [{ pressed }]
});

test('a button pressed after the gamepad was plugged in is seen', async () => {
    const handlers = {};
    let pads = [snapshot(false)];
    const jQuery = () => ({ on: (list) => void Object.assign(handlers, list) });
    jQuery.proxy = (fn) => fn;
    jQuery.each = (list, fn) => list.forEach((item, i) => fn(i, item));
    const window = {};
    await load('pxgamepad.js', { window, jQuery, navigator: { getGamepads: () => pads } });
    const pad = new window.PxGamepad();
    for (const name of ['gamepadconnected', 'gamepaddisconnected']) handlers[name] = null;
    pad.start();
    const event = (name) => handlers[name].call(pad, { originalEvent: { gamepad: snapshot(false) } });

    const pressed = [];
    pad.buttonOn('a', () => pressed.push('a'));
    event('gamepadconnected');
    pad.update();
    pads = [snapshot(true)];
    pad.update();
    assert.deepEqual(pressed, ['a']);

    pads = [null];
    event('gamepaddisconnected');
    assert.equal(pad.getGamepad(), null);
});

test('the joystick is let go of when the phone takes the touch away', async () => {
    const window = target();
    const container = target();
    const page = { window, document: { createElement: target, body: target() } };
    page.$ = () => ({ offset: () => ({ left: 0, top: 0 }), css: () => '1' });
    await load('virtualjoystick.js', page);
    const joystick = new page.VirtualJoystick({ container, mouseSupport: true, game: { usejoystick: true, renderer: { gameZoom: 1 } } });

    const touch = (x) => ({ changedTouches: [{ identifier: 7, pageX: x, pageY: 100 }], preventDefault() {} });
    container.fire('touchstart', touch(100));
    container.fire('touchmove', touch(200));
    assert.equal(joystick.right(), true);
    container.fire('touchcancel', touch(200)); // a call comes in, or a swipe from the edge
    assert.equal(joystick.isActive(), false);
    container.fire('touchstart', touch(100));
    container.fire('touchmove', touch(0));
    assert.equal(joystick.left(), true, 'the next touch works');
    container.fire('touchend', touch(0));

    // The mouse button let go over a window of the game's, outside the map.
    container.fire('mousedown', { pageX: 100, pageY: 100 });
    container.fire('mousemove', { pageX: 200, pageY: 100 });
    assert.equal(joystick.right(), true);
    window.fire('mouseup', { pageX: 300, pageY: 100 });
    assert.equal(joystick.isActive(), false);

    joystick.destroy();
    assert.equal(container.listening() + window.listening(), 0);
});
