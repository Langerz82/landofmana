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

await import('../../js/globaltypes.js');
globalThis.G_TILESIZE = 16;
const { default: Pathfinder } = await import('../../js/pathfinder.js');

// A 10x8 tile grid with a wall at x=4 from the top down to y=5, so the only
// way past it is along the bottom two rows (as in the gameserver's test).
function wallGrid() {
    const grid = [...Array(8)].map(() => Array(10).fill(0));
    for (let y = 0; y < 6; y++) grid[y][4] = 1;
    return grid;
}

test('findPath goes round a wall, from start to end, on open tiles only', () => {
    const grid = wallGrid();
    const pf = new Pathfinder(10, 8);
    const path = pf.findPath(grid, [1, 1], [8, 1]);
    assert.ok(path, 'a path exists');
    assert.deepEqual(path[0], [1, 1]);
    assert.deepEqual(path.at(-1), [8, 1]);
    assert.ok(pf.isValidPath(path), 'only horizontal and vertical steps');
    assert.ok(pf.isValidGridPath(grid, path), 'crosses open tiles only');
});

test('findPath returns null when the target is a wall or walled in', () => {
    const pf = new Pathfinder(10, 8);
    assert.equal(pf.findPath(wallGrid(), [1, 1], [4, 1]), null);
    const boxed = wallGrid();
    for (let x = 0; x < 10; x++) boxed[6][x] = boxed[7][x] = 1;
    assert.equal(pf.findPath(boxed, [1, 1], [8, 1]), null);
});

test('findDirectPath takes one turn at most, and none through a wall', () => {
    const pf = new Pathfinder(10, 8);
    assert.deepEqual(pf.findDirectPath(wallGrid(), [1, 1], [1, 5]), [[1, 1], [1, 5]]);
    assert.deepEqual(pf.findDirectPath(wallGrid(), [1, 1], [3, 5]), [[1, 1], [1, 5], [3, 5]]);
    assert.equal(pf.findDirectPath(wallGrid(), [1, 1], [8, 1]), null);
});

test('dropUneededNodes keeps only the turns', () => {
    const pf = new Pathfinder(10, 8);
    assert.deepEqual(
        pf.dropUneededNodes([[1, 1], [2, 1], [2, 1], [3, 1], [3, 2], [3, 4]]),
        [[1, 1], [3, 1], [3, 4]]
    );
});
