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
import { makeWorld } from '../helpers/gameworld.js';

test('the server can walk a player somewhere, on the map they are on now', (t) => {
    const { world, map, join } = makeWorld(t, 2);
    const p = join('Hero');
    p.go(216, 168);
    assert.deepEqual(p.getLastMove(), [216, 168]);
    p.forceStop();

    map.entities.removePlayer(p, false);
    p.setMap(world.maps[1]);
    world.maps[1].entities.addPlayer(p);
    p.setPosition(168, 168);
    world.maps[1].grid[10][12] = 1; // in the way on this map only
    p.go(216, 168);
    assert.ok(p.path.length > 2);
});
