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
import { withLock } from '../../js/database/keylock.js';

const later = () => new Promise((r) => setImmediate(r));

test('holders of one key take turns, in order; other keys do not wait', async () => {
    const seen = [];
    const hold = (key, name) => withLock(key, async () => {
        seen.push(name + ' in');
        await later();
        seen.push(name + ' out');
        return name;
    });
    const all = [hold('a', 1), hold('a', 2), hold('b', 3), hold('a', 4)];
    assert.deepEqual(seen, ['1 in', '3 in']); // a free lock is taken at once
    assert.deepEqual(await Promise.all(all), [1, 2, 3, 4]);
    assert.deepEqual(seen.filter((s) => s[0] !== '3'), ['1 in', '1 out', '2 in', '2 out', '4 in', '4 out']);
});

test('an error reaches the caller and frees the lock', async () => {
    const broken = withLock('a', async () => {
        await later();
        throw new Error('no database');
    });
    const next = withLock('a', () => 'next');
    await assert.rejects(broken, /no database/);
    assert.equal(await next, 'next');
});
