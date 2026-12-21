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
import Scheduler from '../../js/core/scheduler.js';

test('a callback runs once its delay has passed, not before', () => {
    let runs = 0;
    Scheduler.schedule(() => runs++, 100);
    const now = Date.now();
    Scheduler.tick(now + 50);
    assert.equal(runs, 0);
    Scheduler.tick(now + 150);
    assert.equal(runs, 1);
    Scheduler.tick(now + 300);
    assert.equal(runs, 1, 'one-shot: does not run again');
});

test('cancel() stops a pending callback and ignores null or used tokens', () => {
    let runs = 0;
    const token = Scheduler.schedule(() => runs++, 10);
    Scheduler.cancel(token);
    Scheduler.cancel(token);
    Scheduler.cancel(null);
    Scheduler.cancel(undefined);
    Scheduler.tick(Date.now() + 1000);
    assert.equal(runs, 0);
});

test('a callback can schedule and cancel others while the tick is running', () => {
    const order = [];
    let later = null;
    Scheduler.schedule(() => {
        order.push('first');
        Scheduler.cancel(later);
        Scheduler.schedule(() => order.push('chained'), 0);
    }, 0);
    later = Scheduler.schedule(() => order.push('cancelled'), 0);
    const now = Date.now() + 10;
    Scheduler.tick(now);
    Scheduler.tick(now + 10);
    assert.deepEqual(order, ['first', 'chained']);
});

test('a throwing callback is logged and the others still run', (t) => {
    t.mock.method(console, 'error', () => {});
    let ran = false;
    Scheduler.schedule(() => {
        throw new Error('boom');
    }, 0);
    Scheduler.schedule(() => (ran = true), 0);
    Scheduler.tick(Date.now() + 10);
    assert.equal(ran, true);
    assert.equal(console.error.mock.callCount(), 1);
});
