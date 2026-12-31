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
import { steadyClock } from '../../js/core/steadyclock.js';
import GameLoop, { STEP_MS } from '../../js/core/gameloop.js';
import Scheduler from '../../js/core/scheduler.js';
import Types from '../../shared/js/gametypes.js';
import { makeWorld } from '../helpers/gameworld.js';

const M = Types.Messages;
const HOUR = 3600 * 1000;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test('a steady clock follows the computer\'s, but never back', () => {
    let time = 1000;
    const told = [];
    const now = steadyClock(() => time, (back) => told.push(back));
    assert.equal(now(), 1000);
    time = 1500;
    assert.equal(now(), 1500);
    time = 500; // set back
    assert.equal(now(), 1500);
    time = 600;
    assert.equal(now(), 1600);
    time = 100; // and again
    assert.equal(now(), 1600);
    time = 5000; // set forward
    assert.equal(now(), 6500);
    assert.deepEqual(told, [1000, 500]);
});

// As main.js does it, on a computer clock that can be set.
function settableClock(t) {
    const real = Date.now;
    let set = 0;
    t.mock.method(Date, 'now', steadyClock(() => real() + set));
    return (ms) => void (set += ms);
}

test('what was scheduled still comes when the clock is set back an hour', async (t) => {
    const setClock = settableClock(t);
    const loop = new GameLoop();
    t.after(() => loop.stop());
    loop.every(STEP_MS, 'scheduler', () => Scheduler.tick());
    loop.start();
    let rang = false;
    Scheduler.schedule(() => (rang = true), 50);
    setClock(-HOUR);
    await wait(300);
    assert.equal(rang, true);
});

test('so do the players: they walk on, and are not disconnected', async (t) => {
    const setClock = settableClock(t);
    const { join } = makeWorld(t);
    const p = join('Alice');
    const send = (...message) => p.connection.receive(message);
    send(M.CW_MOVE, Date.now(), p.id, 0, 4, 168, 168);
    setClock(-HOUR);
    await wait(400);
    send(M.CW_MOVE, Date.now(), p.id, 0, 4, 184, 168);
    await wait(400);
    assert.equal(p.packetHandler.movementHandler.hasPending(), false);
    assert.deepEqual([p.moveAnchor.x, p.moveAnchor.y], [184, 168]);
    // What a client sends standing still, for much longer than one second's worth.
    for (let i = 0; i < 5; i++) {
        for (let j = 0; j < 45; j++) send(M.CW_REQUEST, 3);
        await wait(1020);
    }
    assert.notEqual(p.connection.gone, true);
});
