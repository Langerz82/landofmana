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
import Lifecycle, { State } from '../../js/app/lifecycle.js';
import Scheduler from '../../js/core/scheduler.js';

// A lifecycle wired to stand-ins. process.exit is recorded instead of run,
// and setTimeout is mocked so closeServer()'s watchdogs fire only on demand.
function setup(t, { connected = true } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const exits = [];
    t.mock.method(process, 'exit', (code) => exits.push(code));
    for (const level of ['info', 'warn', 'error']) t.mock.method(console, level, () => {});
    const calls = [];
    const server = {
        userConn: { disconnect: () => calls.push('disconnect') },
        close: () => calls.push('close')
    };
    const world = { save: () => calls.push('save') };
    const userServer = {
        isConnected: () => connected,
        requestConfirmedSave: () => calls.push('requestSave')
    };
    const lifecycle = new Lifecycle();
    lifecycle.attach(server, world, userServer);
    return { lifecycle, world, calls, exits };
}

// Runs the scheduler's pending timers (the exit after the disconnect flush).
function runTimers() {
    Scheduler.tick(Date.now() + 10000);
    Scheduler.tick(Date.now() + 20000);
}

test('closeServer asks the userserver for a confirmed save, then waits', (t) => {
    const { lifecycle, calls, exits } = setup(t);
    lifecycle.closeServer();
    assert.equal(lifecycle.state, State.SAVING);
    assert.deepEqual(calls, ['requestSave']);
    assert.deepEqual(exits, []);
});

test('a second closeServer while saving does nothing', (t) => {
    const { lifecycle, calls } = setup(t);
    lifecycle.closeServer();
    lifecycle.closeServer();
    assert.deepEqual(calls, ['requestSave']);
});

test('a confirmed save disconnects and exits with 0', (t) => {
    const { lifecycle, calls, exits } = setup(t);
    lifecycle.closeServer();
    lifecycle.handleWorldSaved(true);
    assert.equal(lifecycle.state, State.EXITING);
    assert.deepEqual(calls, ['requestSave', 'disconnect', 'close']);
    runTimers();
    assert.deepEqual(exits, [0]);
});

test('a save the userserver could not confirm exits with 1', (t) => {
    const { lifecycle, exits } = setup(t);
    lifecycle.closeServer();
    lifecycle.handleWorldSaved(false);
    runTimers();
    assert.deepEqual(exits, [1]);
});

test('an older userserver that never starts the save: save unconfirmed after 5s', (t) => {
    const { lifecycle, calls, exits } = setup(t);
    lifecycle.closeServer();
    t.mock.timers.tick(5000);
    assert.deepEqual(calls, ['requestSave', 'save']);
    runTimers();
    assert.deepEqual(calls, ['requestSave', 'save', 'disconnect', 'close']);
    assert.deepEqual(exits, [0]);
});

test('a save that is never confirmed is forced to exit after 60s', (t) => {
    const { lifecycle, exits } = setup(t);
    lifecycle.closeServer();
    lifecycle.saveServer(); // the userserver started it, so no fallback
    t.mock.timers.tick(60000);
    assert.deepEqual(exits, [1]);
});

test('a confirmation that arrives without a local shutdown is ignored', (t) => {
    const { lifecycle, calls } = setup(t);
    lifecycle.handleWorldSaved(true);
    assert.equal(lifecycle.state, State.RUNNING);
    assert.deepEqual(calls, []);
});

test('with no userserver link, closeServer exits at once with 1', (t) => {
    const { lifecycle, calls, exits } = setup(t, { connected: false });
    lifecycle.closeServer();
    assert.deepEqual(exits, [1]);
    assert.deepEqual(calls, []);
});

test('safeExit only runs once', (t) => {
    const { lifecycle, calls, exits } = setup(t);
    lifecycle.safeExit(1);
    lifecycle.safeExit(0);
    assert.deepEqual(calls, ['disconnect', 'close']);
    runTimers();
    assert.deepEqual(exits, [1]);
});

test('a shutdown stops play at once, and marks when its last save has gone', (t) => {
    const { lifecycle, world } = setup(t);
    lifecycle.saveServer(); // an ordinary save
    assert.ok(!world.closing && !world.closingSaved);
    lifecycle.closeServer();
    assert.ok(world.closing && !world.closingSaved);
    lifecycle.saveServer(); // the userserver answered the request
    assert.ok(world.closingSaved);
});

test('the userserver shutting down stops play too, then closes this server', (t) => {
    const { lifecycle, world, calls, exits } = setup(t);
    lifecycle.prepareToClose();
    lifecycle.saveServer();
    assert.ok(world.closing && world.closingSaved);
    assert.deepEqual(calls, ['save']);
    lifecycle.safeExit(); // UW_WORLD_CLOSE
    runTimers();
    assert.deepEqual(exits, [0]);
});

test('a userserver that never says to close: forced to exit after 90s', (t) => {
    const { lifecycle, exits } = setup(t);
    lifecycle.prepareToClose();
    t.mock.timers.tick(89000);
    assert.deepEqual(exits, []);
    t.mock.timers.tick(1000);
    assert.deepEqual(exits, [1]);
});

test('a save made while the players stay is not their last one', (t) => {
    const { lifecycle, world } = setup(t);
    const updates = [];
    world.save = (update) => updates.push(update);
    lifecycle.saveServer(); // the console's "save"
    lifecycle.closeServer();
    lifecycle.saveServer();
    assert.deepEqual(updates, [true, false]);
});

// Each server is told by LOM_RESTART whether something starts it again.
function restartable(t, value) {
    const before = process.env.LOM_RESTART;
    t.after(() => (before === undefined ? delete process.env.LOM_RESTART : (process.env.LOM_RESTART = before)));
    if (value) process.env.LOM_RESTART = '1';
    else delete process.env.LOM_RESTART;
}

test('after an uncaught error it saves, then stops to be started again', (t) => {
    const { lifecycle, calls, exits } = setup(t);
    restartable(t, true);
    lifecycle.restart();
    lifecycle.restart();
    assert.deepEqual([lifecycle.state, calls, exits], [State.SAVING, ['requestSave'], []]);
    lifecycle.handleWorldSaved(true);
    runTimers();
    assert.deepEqual(exits, [70]);
});

test('... also when the save is never confirmed', (t) => {
    const { lifecycle, exits } = setup(t);
    restartable(t, true);
    lifecycle.restart();
    lifecycle.saveServer();
    t.mock.timers.tick(60000);
    assert.deepEqual(exits, [70]);
});

test('... but carries on when nothing would start it again, or nothing can be saved', (t) => {
    for (const [restarts, connected] of [[false, true], [true, false]]) {
        const { lifecycle, calls, exits } = setup(t, { connected });
        restartable(t, restarts);
        lifecycle.restart();
        t.mock.timers.tick(60000);
        assert.deepEqual([lifecycle.state, calls, exits], [State.RUNNING, [], []]);
        t.mock.timers.reset();
        t.mock.restoreAll();
    }
});
