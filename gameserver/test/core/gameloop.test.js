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
import GameLoop, { STEP_MS } from '../../js/core/gameloop.js';

function steps(loop, n) {
    for (let i = 0; i < n; i++) loop._step(Date.now());
}

test('each job runs every periodMs, rounded to whole steps', () => {
    const loop = new GameLoop();
    const runs = { every: 0, two: 0, ten: 0 };
    loop.every(STEP_MS, 'every', () => runs.every++);
    loop.every(STEP_MS * 2, 'two', () => runs.two++);
    loop.every(STEP_MS * 10, 'ten', () => runs.ten++);
    steps(loop, 100);
    assert.deepEqual(runs, { every: 100, two: 50, ten: 10 });
});

test('a period shorter than a step still runs once per step', () => {
    const loop = new GameLoop();
    let runs = 0;
    loop.every(1, 'fast', () => runs++);
    steps(loop, 5);
    assert.equal(runs, 5);
});

test('jobs due in the same step run in the order they were added', () => {
    const loop = new GameLoop();
    const order = [];
    loop.every(STEP_MS * 2, 'a', () => order.push('a'));
    loop.every(STEP_MS, 'b', () => order.push('b'));
    loop.every(STEP_MS * 2, 'c', () => order.push('c'));
    steps(loop, 2);
    assert.deepEqual(order, ['b', 'a', 'b', 'c']);
});

test('a throwing job is logged and the rest of the step still runs', (t) => {
    t.mock.method(console, 'error', () => {});
    const loop = new GameLoop();
    let after = 0;
    loop.every(STEP_MS, 'bad', () => {
        throw new Error('boom');
    });
    loop.every(STEP_MS, 'after', () => after++);
    steps(loop, 3);
    assert.equal(after, 3);
    assert.equal(console.error.mock.callCount(), 3);
});

test('after a stall the missed steps run, up to about a second', (t) => {
    t.mock.method(console, 'warn', () => {});
    const loop = new GameLoop();
    let runs = 0;
    loop.every(STEP_MS, 'count', () => runs++);
    let now = 1000000;
    t.mock.method(Date, 'now', () => now);
    loop.start();
    loop.stop();
    now += STEP_MS * 5 + 3;
    loop._wake();
    loop.stop();
    assert.equal(runs, 5, 'five missed steps run back to back');
    now += 10000;
    loop._wake();
    loop.stop();
    assert.equal(runs, 5 + 60, 'a long stall is capped at 60 steps');
    assert.equal(console.warn.mock.callCount(), 1);
});
