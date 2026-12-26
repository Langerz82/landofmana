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

test('no player fits past any edge of the map', (t) => {
    const { map } = makeWorld(t);
    const end = map.width * 16;
    // (centre of the player; the edge tiles' own centres are 8 and end - 8)
    for (const v of [8, end - 8]) for (const [x, y] of [[v, 100], [100, v], [v, v]]) assert.equal(map.isColliding(x, y), false);
    for (const v of [7, 0, -8, end - 7, end, end + 8])
        for (const [x, y] of [[v, 100], [100, v], [v, v]]) assert.equal(map.isColliding(x, y), true, x + ',' + y);
});
