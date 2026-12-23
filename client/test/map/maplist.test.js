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
await import('../../js/main/main.js');
const { flattenMapList } = await import('../../js/game.js');

test('a map file\'s index is its map number x 100 + its place in the list', () => {
    assert.deepEqual(flattenMapList({ map0: ['map0/a'], map1: ['map1/a', 'map1/b'], map3: ['map3'] }), {
        0: 'map0/a',
        100: 'map1/a',
        101: 'map1/b',
        300: 'map3'
    });
});

test('gaps, and names that are not maps, are skipped', () => {
    assert.deepEqual(flattenMapList({ map2: ['a', null, 'c'], other: ['x'], map4: 'y' }), { 200: 'a', 202: 'c' });
});

test('the older flat list still reads', () => {
    assert.deepEqual(flattenMapList(['map0', '', 'map2']), { 0: 'map0', 2: 'map2' });
});
