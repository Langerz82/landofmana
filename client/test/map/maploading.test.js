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
import '../helpers/browser.js';

await import('../../js/home.js');
const { default: GameMap } = await import('../../js/map/map.js');

// A map that fails to download `failures` times. go(): lets the waits pass.
function load(t, failures) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.mock.method(console, 'warn', () => {});
    t.mock.method(console, 'error', () => {});
    let tries = 0;
    t.mock.method(globalThis, 'fetch', async () => {
        if (tries++ < failures) throw new Error('no network');
        return { ok: true, json: async () => ({}) };
    });
    const shown = [];
    const game = { renderer: { tilesets: [] }, clienterror_callback: (text) => shown.push(text) };
    const map = new GameMap(game, 0, 'map0');
    map.loadMapData = () => (map.mapLoaded = true);
    game.currentMap = map;
    const go = async () => {
        for (let i = 0; i < 12; i++) {
            for (let j = 0; j < 20; j++) await new Promise((done) => setImmediate(done));
            t.mock.timers.tick(1000);
        }
    };
    return { game, map, shown, go, tries: () => tries };
}

test('a map that does not download is tried again', async (t) => {
    const { map, shown, go, tries } = load(t, 2);
    await go();
    assert.deepEqual([map.mapLoaded, tries(), shown], [true, 3, []]);
});

test('the player is told when it never does', async (t) => {
    const { map, shown, go, tries } = load(t, Infinity);
    await go();
    assert.deepEqual([map.mapLoaded, tries(), shown.length], [false, 4, 1]);
    assert.match(shown[0], /could not be loaded/);
});

test('but not when they are no longer going there', async (t) => {
    const { game, shown, go, tries } = load(t, Infinity);
    game.currentMap = null;
    await go();
    assert.deepEqual([tries(), shown], [1, []]);
});
