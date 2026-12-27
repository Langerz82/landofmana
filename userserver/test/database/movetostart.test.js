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


import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initMigrations } from '../../js/database/redis/migrations/index.js';
import { moveAllToStart } from '../../js/database/redis/migrations/positions.js';
import { mapCodec } from '../../js/database/storageformat.js';

const run = () => new Promise((resolve) => moveAllToStart((err, count) => resolve({ err, count })));

function fakeRedis(data, failFor) {
    initMigrations({
        client: {
            scanKeys: (pattern, callback) =>
                callback(null, Object.keys(data).filter((key) => key.startsWith(pattern.slice(0, -1)))),
            hset: async (key, field, value) => {
                if (key === failFor) throw new Error('disk full');
                data[key][field] = value;
            }
        }
    });
}

test('movetostart: every character loses their position, and nothing else', async () => {
    const data = {
        'p:Bob': { map: '{"mapIndex":300,"x":8168,"y":8168,"orientation":2}', gold: '50' },
        'p:Ann': { map: '100,4296,14392,1', completeQuests: '{"1010000023701":{"npcid":1}}' },
        'u:bob': { map: 'not a character' }
    };
    fakeRedis(data);
    assert.deepEqual(await run(), { err: null, count: 2 });
    for (const key of ['p:Bob', 'p:Ann'])
        assert.deepEqual(mapCodec.read(data[key].map), { mapIndex: 0, x: 0, y: 0, orientation: 0 });
    assert.equal(data['p:Bob'].gold, '50');
    assert.equal(data['p:Ann'].completeQuests, '{"1010000023701":{"npcid":1}}');
    assert.equal(data['u:bob'].map, 'not a character');
});

test('movetostart: one that fails is reported, and the rest are still moved', async () => {
    const data = { 'p:Bob': { map: 'x' }, 'p:Ann': { map: 'x' } };
    fakeRedis(data, 'p:Bob');
    const { err, count } = await run();
    assert.match(err.message, /disk full/);
    assert.equal(count, 1);
    assert.equal(data['p:Bob'].map, 'x');
    assert.notEqual(data['p:Ann'].map, 'x');
});
