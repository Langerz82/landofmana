// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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

// How a character's stats are stored (js/database/storageformat.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statsCodec } from '../../js/database/storageformat.js';

test('stats of the days of the energy stat are read by name, not by position', () => {
    const old = statsCodec.fromLegacy('28,8,28,8,9,3');
    assert.deepEqual(old, { attack: 28, defense: 8, health: 28, energy: 8, luck: 9, free: 3 });
    assert.deepEqual(statsCodec.toArray(statsCodec.write(old)).map(Number), [28, 8, 28, 9, 3]);
    assert.equal(statsCodec.toLegacy(old), '28,8,28,8,9,3');
    // and stored without it, as an old failed save is
    assert.equal(statsCodec.write(old), '{"attack":28,"defense":8,"health":28,"luck":9,"free":3}');
    assert.equal(old.energy, 8);
});

test('going back to the old format gives a character the energy of its level', () => {
    const back = (attack, free) => statsCodec.toLegacy({ attack, defense: 2, health: 2, luck: 2, free });
    assert.equal(back(2, 0), '2,2,2,2,2,0'); // level 1
    assert.equal(back(30, 36), '30,2,2,8,2,36'); // level 12
});
