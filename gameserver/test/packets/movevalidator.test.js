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

// Server-side movement validation (packets/movevalidator.js): a position a
// client reports is accepted only if the player could have walked there
// legally, at their real speed, from the last position the server accepted.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tryMoveTo, tryStartPath } from '../../js/packets/movevalidator.js';
import Pathfinder from '../../js/map/pathfinder.js';
import { G_TILESIZE, G_MAX_LATENCY } from '../../js/core/constants.js';

const T = G_TILESIZE;
const MS_PER_PIXEL = 10;

// A 10x8 tile map with a wall at x=4, rows 0-5.
function makeMap() {
    const grid = [...Array(8)].map(() => Array(10).fill(0));
    for (let y = 0; y < 6; y++) grid[y][4] = 1;
    return {
        grid,
        isColliding: (x, y) => grid[Math.floor(y / T)][Math.floor(x / T)] === 1,
        entities: { pathfinder: new Pathfinder(10, 8) }
    };
}

// A player standing at tile (1,1), entered on the map, last move accepted at t0.
function makePlayer(t0) {
    const p = {
        map: makeMap(),
        x: T,
        y: T,
        mapStatus: 2,
        moveDelay: MS_PER_PIXEL,
        moveClock: t0,
        // as Player.setMoveAnchor
        setMoveAnchor(x, y, now = Date.now()) {
            this.moveAnchor = { map: this.map, x, y, path: null, at: now };
            this.moveClock = now;
        }
    };
    p.setMoveAnchor(p.x, p.y, t0);
    return p;
}

// Where the server's own walk (js/map/updater.js) has taken the player.
function serverWalkedTo(p, x, y) {
    p.x = x;
    p.y = y;
}

const t0 = 1000000;

test('nothing is accepted before the player has entered the map', () => {
    const p = makePlayer(t0);
    p.mapStatus = 1;
    assert.equal(tryMoveTo(p, 2 * T, T, t0 + 1000), false);
});

test('a straight move at the real speed is accepted and becomes the anchor', () => {
    const p = makePlayer(t0);
    const dist = 2 * T; // 32 px = 320 ms
    serverWalkedTo(p, 3 * T, T);
    assert.equal(tryMoveTo(p, 3 * T, T, t0 + dist * MS_PER_PIXEL), true);
    assert.equal(p.moveAnchor.x, 3 * T);
    assert.equal(p.moveAnchor.y, T);
});

test('a move faster than the real speed (beyond the latency slack) is refused', () => {
    const p = makePlayer(t0);
    const tooSoon = t0 + 2 * T * MS_PER_PIXEL - G_MAX_LATENCY - 1;
    assert.equal(tryMoveTo(p, 3 * T, T, tooSoon), false);
    assert.equal(p.moveAnchor.x, T, 'the anchor is unchanged');
});

test('up to G_MAX_LATENCY early is allowed, for network jitter', () => {
    const p = makePlayer(t0);
    const early = t0 + 2 * T * MS_PER_PIXEL - G_MAX_LATENCY;
    serverWalkedTo(p, 3 * T - G_MAX_LATENCY / MS_PER_PIXEL, T);
    assert.equal(tryMoveTo(p, 3 * T, T, early), true);
});

test('spamming moves cannot bank extra distance', () => {
    const p = makePlayer(t0);
    const when = t0 + 2 * T * MS_PER_PIXEL;
    serverWalkedTo(p, 3 * T, T);
    assert.equal(tryMoveTo(p, 3 * T, T, when), true);
    serverWalkedTo(p, 3 * T, 3 * T);
    assert.equal(tryMoveTo(p, 3 * T, 3 * T, when), false, 'a second 32 px at the same moment');
});

test('time spent standing still is not walking time', () => {
    const late = t0 + 60000;
    assert.equal(tryMoveTo(makePlayer(t0), 3 * T, T, late), false, 'on a straight line');
    assert.equal(tryMoveTo(makePlayer(t0), 2 * T, T, late), true, 'within the latency slack');

    const p = makePlayer(t0);
    assert.equal(tryStartPath(p, [[T, T], [T, 6 * T], [8 * T, 6 * T]], t0), true);
    assert.equal(tryMoveTo(p, 4 * T, 6 * T, late), false, 'along a path the server is not walking');
});

test('a client is not refused for being ahead of a server that stalled', () => {
    const p = makePlayer(t0);
    const now = t0 + 2 * T * MS_PER_PIXEL;
    p.map.updater = { time: now };
    assert.equal(tryMoveTo(p, 3 * T, T, now), false);
    p.map.updater.time = t0;
    assert.equal(tryMoveTo(p, 3 * T, T, now), true);
});

test('moving into a wall, diagonally, or through a wall is refused', () => {
    const late = t0 + 100000;
    assert.equal(tryMoveTo(makePlayer(t0), 4 * T, T, late), false, 'into the wall tile');
    assert.equal(tryMoveTo(makePlayer(t0), 2 * T, 2 * T, late), false, 'diagonal');
    assert.equal(tryMoveTo(makePlayer(t0), 6 * T, T, late), false, 'through the wall');
});

test('a click-to-move path is accepted, then moves along it are measured on it', () => {
    const p = makePlayer(t0);
    const path = [[T, T], [T, 6 * T], [8 * T, 6 * T]];
    assert.equal(tryStartPath(p, path, t0), true);
    // 5 tiles down then 3 along: 8 tiles = 128 px = 1280 ms
    serverWalkedTo(p, 4 * T, 6 * T);
    assert.equal(tryMoveTo(p, 4 * T, 6 * T, t0 + 128 * MS_PER_PIXEL), true);
});

test('while following a path, a point off it is refused even if a straight move could reach it', () => {
    const p = makePlayer(t0);
    assert.equal(tryStartPath(p, [[T, T], [T, 6 * T], [8 * T, 6 * T]], t0), true);
    assert.equal(tryMoveTo(p, 3 * T, T, t0 + 100000), false);
});

test('a path that crosses a wall is refused', () => {
    const p = makePlayer(t0);
    assert.equal(tryStartPath(p, [[T, T], [8 * T, T]], t0), false);
});
