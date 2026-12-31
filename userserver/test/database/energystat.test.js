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

// The migration that takes the energy stat out of saved characters
// (js/database/redis/migrations/energystat.js).

import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { initEnergyStatMigration, removeEnergyStat } from '../../js/database/redis/migrations/energystat.js';

const DONE = 'migrations:energy_stat_removed';
const OLD = '{"attack":28,"defense":8,"health":28,"energy":8,"luck":8,"free":0}';
const NEW = '{"attack":28,"defense":8,"health":28,"luck":8,"free":0}';
const run = () => new Promise((resolve, reject) => removeEnergyStat((err) => (err ? reject(err) : resolve())));

// The few Redis commands it uses, on a plain object. failFor: a key that can't be written.
let data;
let failFor;
beforeEach(() => {
    data = {};
    failFor = null;
    initEnergyStatMigration({
        client: {
            get: async (key) => data[key] ?? null,
            set: async (key, value) => void (data[key] = value),
            hset: async (key, field, value) => {
                if (key === failFor) throw new Error('disk full');
                data[key][field] = value;
            },
            scanKeys: async () => Object.keys(data).filter((key) => key.startsWith('p:')),
            multi() {
                const values = [];
                return {
                    hget: (key, field) => void values.push(data[key][field] ?? null),
                    exec: async () => values
                };
            }
        }
    });
});

test('energy goes, and everything else stays as it is', async () => {
    // more than one batch
    for (let i = 0; i < 450; i++) data['p:Hero' + i] = { stats: OLD, gold: '50' };
    const others = {
        'p:Done': { stats: '{ "attack":2, "luck":2 }' }, // (spacing that writing it again would lose)
        'p:Empty': { gold: '0' },
        'p:Bad': { stats: 'not json' },
        'u:bob': { stats: OLD }
    };
    Object.assign(data, structuredClone(others));
    await run();
    for (let i = 0; i < 450; i++) assert.deepEqual(data['p:Hero' + i], { stats: NEW, gold: '50' });
    for (const key in others) assert.deepEqual(data[key], others[key]);
    assert.equal(data[DONE], '1');
});

test('it runs once', async () => {
    data[DONE] = '1';
    data['p:Hero'] = { stats: OLD };
    await run();
    assert.equal(data['p:Hero'].stats, OLD);
});

test('a character that fails is left alone, and the next start carries on', async () => {
    data['p:Ann'] = { stats: OLD };
    data['p:Bob'] = { stats: OLD };
    failFor = 'p:Bob';
    await run();
    assert.deepEqual([data['p:Ann'].stats, data['p:Bob'].stats, data[DONE]], [NEW, OLD, undefined]);
    failFor = null;
    await run();
    assert.deepEqual([data['p:Bob'].stats, data[DONE]], [NEW, '1']);
});
