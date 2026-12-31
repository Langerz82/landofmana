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
import Lifecycle from '../../js/app/lifecycle.js';
import { worldHandlers, removeWorldHandler } from '../../js/core/context.js';

// A lifecycle with one stand-in gameserver. process.exit is recorded instead
// of run, and time only moves when a test ticks it.
function setup(t) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    const exits = [];
    t.mock.method(process, 'exit', (code) => exits.push(code));
    for (const level of ['log', 'info', 'warn', 'error']) t.mock.method(console, level, () => {});
    const calls = [];
    const wh = {
        game_server: true,
        world: {},
        saved: false,
        sendWorldSave: () => calls.push('save'),
        sendWorldClose: () => calls.push('close'),
        savedWorldState: () => wh.saved
    };
    worldHandlers.push(wh);
    t.after(() => removeWorldHandler(wh));
    return { lifecycle: new Lifecycle(), wh, calls, exits };
}

test('shutdown saves, waits for the save, closes the gameservers, then exits 0', (t) => {
    const { lifecycle, wh, calls, exits } = setup(t);
    lifecycle.closeServer();
    assert.equal(lifecycle.isRunning, false);
    t.mock.timers.tick(5000);
    assert.deepEqual(calls, ['save']);
    wh.saved = true;
    t.mock.timers.tick(500);
    assert.deepEqual(calls, ['save', 'close']);
    removeWorldHandler(wh);
    t.mock.timers.tick(250);
    t.mock.timers.tick(500);
    assert.deepEqual(exits, [0]);
});

test('a second closeServer does nothing', (t) => {
    const { lifecycle, calls } = setup(t);
    lifecycle.closeServer();
    lifecycle.closeServer();
    assert.deepEqual(calls, ['save']);
});

test('a save that never finishes: the gameservers are closed after 60s', (t) => {
    const { lifecycle, calls } = setup(t);
    lifecycle.closeServer();
    t.mock.timers.tick(59000);
    assert.deepEqual(calls, ['save']);
    t.mock.timers.tick(2000);
    assert.deepEqual(calls, ['save', 'close']);
});

test('a gameserver that has not logged in is not waited for', (t) => {
    const { lifecycle, wh, calls, exits } = setup(t);
    wh.game_server = false;
    lifecycle.closeServer();
    t.mock.timers.tick(500);
    t.mock.timers.tick(250);
    t.mock.timers.tick(500);
    assert.deepEqual(calls, []);
    assert.deepEqual(exits, [0]);
});

test('shutdown hooks run', (t) => {
    const { lifecycle, calls } = setup(t);
    lifecycle.onShutdown(() => calls.push('hook'));
    lifecycle.closeServer();
    assert.deepEqual(calls, ['hook', 'save']);
});

test('the gameservers are told it is the last save only when shutting down', (t) => {
    const { lifecycle, wh } = setup(t);
    const closing = [];
    wh.sendWorldSave = (c) => closing.push(!!c);
    lifecycle.saveServer(); // the console's "save"
    lifecycle.closeServer();
    assert.deepEqual(closing, [false, true]);
});

// Each server is told by LOM_RESTART whether something starts it again.
function restartable(t, value) {
    const before = process.env.LOM_RESTART;
    t.after(() => (before === undefined ? delete process.env.LOM_RESTART : (process.env.LOM_RESTART = before)));
    if (value) process.env.LOM_RESTART = '1';
    else delete process.env.LOM_RESTART;
}

test('after an uncaught error it stops to be started again, with the writes done and the gameservers left alone', (t) => {
    const { lifecycle, wh, calls, exits } = setup(t);
    restartable(t, true);
    wh.pendingWrites = new Set(['character Bob']);
    lifecycle.onShutdown(() => calls.push('hook'));
    lifecycle.restart();
    lifecycle.restart();
    assert.equal(lifecycle.isRunning, false);
    t.mock.timers.tick(5000);
    assert.deepEqual(exits, []);
    wh.pendingWrites.clear();
    t.mock.timers.tick(250);
    assert.equal(exits[0], 70);
    assert.deepEqual(calls, ['hook']);
});

test('... and does not wait for a write forever', (t) => {
    const { lifecycle, wh, exits } = setup(t);
    restartable(t, true);
    wh.pendingWrites = new Set(['stuck']);
    lifecycle.restart();
    t.mock.timers.tick(9500);
    assert.deepEqual(exits, []);
    t.mock.timers.tick(500);
    assert.equal(exits[0], 70);
});

test('... but carries on when nothing would start it again', (t) => {
    const { lifecycle, exits } = setup(t);
    restartable(t, false);
    lifecycle.restart();
    t.mock.timers.tick(20000);
    assert.equal(lifecycle.isRunning, true);
    assert.deepEqual(exits, []);
});
