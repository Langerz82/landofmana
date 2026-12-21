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
import Pathfinder from '../../js/map/pathfinder.js';

// A 10x8 tile grid with a wall at x=4 from the top down to y=5, so the only
// way past it is along the bottom two rows.
function wallGrid() {
    const grid = [...Array(8)].map(() => Array(10).fill(0));
    for (let y = 0; y < 6; y++) grid[y][4] = 1;
    return grid;
}

// Every segment is horizontal or vertical and every tile it covers is open.
function assertWalkable(grid, path) {
    for (let i = 1; i < path.length; i++) {
        const [x1, y1] = path[i - 1];
        const [x2, y2] = path[i];
        assert.ok(x1 === x2 || y1 === y2, 'segment ' + i + ' is axis-aligned');
        const xs = [Math.floor(Math.min(x1, x2)), Math.floor(Math.max(x1, x2))];
        const ys = [Math.floor(Math.min(y1, y2)), Math.floor(Math.max(y1, y2))];
        for (let y = ys[0]; y <= ys[1]; y++)
            for (let x = xs[0]; x <= xs[1]; x++)
                assert.equal(grid[y][x], 0, 'tile ' + x + ',' + y + ' is open');
    }
}

test('findPath goes round a wall, from start to end, on open tiles only', () => {
    const grid = wallGrid();
    const path = new Pathfinder(10, 8).findPath(grid, [1, 1], [8, 1]);
    assert.ok(path, 'a path exists');
    assert.deepEqual(path[0], [1, 1]);
    assert.deepEqual(path[path.length - 1], [8, 1]);
    assertWalkable(grid, path);
});

test('findPath returns null when the target is a wall or walled in', () => {
    const pf = new Pathfinder(10, 8);
    assert.equal(pf.findPath(wallGrid(), [1, 1], [4, 1]), null);
    const boxed = wallGrid();
    for (let x = 0; x < 10; x++) boxed[6][x] = boxed[7][x] = 1;
    assert.equal(pf.findPath(boxed, [1, 1], [8, 1]), null);
});

test('findDirectPath is a straight line when clear, null when blocked', () => {
    const pf = new Pathfinder(10, 8);
    assert.deepEqual(pf.findDirectPath(wallGrid(), [1, 7], [8, 7]), [[1, 7], [8, 7]]);
    assert.equal(pf.findDirectPath(wallGrid(), [1, 1], [8, 1]), null);
});

test('getPathDistance adds up the segment lengths', () => {
    const pf = new Pathfinder(10, 8);
    assert.equal(pf.getPathDistance([[0, 0], [3, 0], [3, 4]]), 7);
});

test('isValidPath accepts axis-aligned paths only', () => {
    const pf = new Pathfinder(10, 8);
    assert.equal(pf.isValidPath([[0, 0], [32, 0], [32, 16]]), true);
    assert.equal(pf.isValidPath([[0, 0], [16, 16]]), false);
});
