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

// Walking as the client reports it, against the server's own walk (map/updater.js):
// honest clients are never pulled back, and standing still earns no head start.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import Updater from '../../js/map/updater.js';
import { G_MAX_LATENCY, G_UPDATE_INTERVAL } from '../../js/core/constants.js';
import { Types } from '../../js/core/common.js';

const M = Types.Messages;
const RIGHT = 4;
const X = 24, Y = 200;

function setup(t) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1760000000000 });
    t.mock.method(performance, 'now', () => Date.now()); // the walk's own clock
    const { world, map, join } = makeWorld(t);
    const p = join('Hero');
    map.updater = new Updater(world, map);
    let sinceUpdate = 0;
    const wait = (ms) => {
        for (let i = 0; i < ms; i++) {
            t.mock.timers.tick(1);
            if (++sinceUpdate < G_UPDATE_INTERVAL) continue;
            sinceUpdate = 0;
            map.updater.update();
        }
    };
    const place = () => {
        p.setPosition(X, Y);
        p.setMoveAnchor(X, Y);
    };
    // (stamped long ago, so that no packet is held back)
    const move = (state, x, y = Y) => {
        p.connection.receive([M.CW_MOVE, Date.now() - 1000, p.id, state, RIGHT, x, y]);
        return p.x === x && p.y === y;
    };
    const path = (nodes) =>
        p.connection.receive([M.CW_MOVEPATH, Date.now() - 1000, p.id, RIGHT, 0, nodes]);
    return { p, map, wait, place, move, path };
}

test('standing still, on the keys or with a wall ahead, is no head start', (t) => {
    const { p, map, wait, place, move, path } = setup(t);
    place();
    wait(5000);
    assert.equal(move(0, X + 160), false);
    assert.equal(p.x, X);

    // nor as the first point of a path
    wait(5000);
    path([[X + 160, Y], [X + 320, Y]]);
    assert.equal(p.x, X);
    assert.ok(!p.isMovingPath());

    // nor while walking into a wall
    map.grid[Math.floor(Y / 16)][Math.floor(X / 16) + 1] = 1;
    place();
    assert.ok(move(1, X));
    wait(5000);
    const at = p.x;
    assert.equal(move(0, at, Y + 160), false);
    assert.equal(p.y, Y);
});

test('an honest walk is accepted whatever the jitter', (t) => {
    const { p, wait, place, move, path } = setup(t);
    const starts = [() => move(1, X), () => path([[X, Y], [X + 560, Y]])];
    for (const start of starts)
        for (const walkMs of [50, 150, 400, 1000, 3000])
            // how much sooner than the start the stop gets here
            for (const early of [-G_MAX_LATENCY, 0, G_MAX_LATENCY])
                for (let phase = 0; phase < G_UPDATE_INTERVAL; phase += 5) {
                    place();
                    wait(phase);
                    start();
                    wait(Math.max(0, walkMs - early));
                    const x = X + Math.floor(walkMs / p.moveDelay);
                    assert.ok(move(0, x), `walked ${walkMs} ms, ${early} ms early, phase ${phase}`);
                    wait(300);
                }
});
