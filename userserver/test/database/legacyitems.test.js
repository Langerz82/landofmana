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


import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    initLegacyItemsMigration,
    OLD_KINDS,
    removeLegacyItems
} from '../../js/database/redis/migrations/legacyitems.js';

// The few Redis commands the migration uses, on plain objects.
function fakeRedis() {
    const data = {};
    const client = { data, failFor: null };
    const ops = {
        get: (key) => data[key] ?? null,
        set: (key, value) => void (data[key] = value),
        hget: (key, field) => data[key]?.[field] ?? null,
        hset: (key, field, value) => void ((data[key] ??= {})[field] = value)
    };
    for (const name of Object.keys(ops)) client[name] = async (...args) => ops[name](...args);
    client.scanKeys = async (pattern) => Object.keys(data).filter((key) => key.startsWith(pattern.slice(0, -1)));
    client.multi = () => {
        const queued = [];
        const m = {
            exec: async () => {
                if (queued.some(([name, key]) => name === 'hset' && key === client.failFor)) throw new Error('disk full');
                return queued.map(([name, ...args]) => ops[name](...args));
            }
        };
        for (const name of Object.keys(ops)) m[name] = (...args) => (queued.push([name, ...args]), m);
        return m;
    };
    return client;
}

const DONE = 'migrations:legacy_items_removed';
const BACKUP = 'migrations:legacy_items_backup';
const item = (slot, kind) => ({ slot, kind, count: 1, durability: 900, durabilityMax: 900, experience: 0 });
const text = JSON.stringify;
const run = () => new Promise((resolve, reject) => removeLegacyItems((err) => (err ? reject(err) : resolve())));

let redis;
beforeEach(() => {
    redis = fakeRedis();
    initLegacyItemsMigration({ client: redis });
});

test('takes the old items out of everything a character, an account and a world hold', async () => {
    redis.data['p:Bob'] = {
        inventory: text([item(0, 34), item(1, 2), item(5, 100)]),
        equipment: text([item(4, 11), item(1, 121)]),
        bank: text([item(9, 33)]),
        inventory_overflow: text([item(40, 1)]),
        // slot 1 is skill 2 (Deadly Attack), not item 2
        shortcuts: text({ 0: [0, 1, 34], 1: [1, 2, 2], 2: [2, 1, 2] }),
        gold: '50'
    };
    redis.data['u:bob'] = { bank: text([item(0, 22), item(1, 200)]), players: text(['Bob']) };
    const listing = (seller, kind) => ({ seller, price: 5, item: { kind, count: 1, durability: 1, durabilityMax: 1, experience: 0 } });
    redis.data['gs:auctions-w1'] = text([listing('Ann', 23), listing('Ann', 201)]);

    await run();

    const bob = redis.data['p:Bob'];
    assert.deepEqual(JSON.parse(bob.inventory), [item(0, 34), item(5, 100)]);
    assert.deepEqual(JSON.parse(bob.equipment), [item(1, 121)]);
    assert.deepEqual(JSON.parse(bob.bank), []);
    assert.deepEqual(JSON.parse(bob.inventory_overflow), []);
    assert.deepEqual(JSON.parse(bob.shortcuts), { 0: [0, 1, 34], 1: [1, 2, 2] });
    assert.equal(bob.gold, '50');
    assert.deepEqual(JSON.parse(redis.data['u:bob'].bank), [item(1, 200)]);
    assert.deepEqual(JSON.parse(redis.data['gs:auctions-w1']), [listing('Ann', 201)]);

    assert.deepEqual(JSON.parse(redis.data[BACKUP]['p:Bob']), {
        inventory: [item(1, 2)],
        equipment: [item(4, 11)],
        bank: [item(9, 33)],
        inventory_overflow: [item(40, 1)],
        shortcuts: [[2, 1, 2]]
    });
    assert.deepEqual(JSON.parse(redis.data[BACKUP]['u:bob']), { bank: [item(0, 22)] });
    assert.deepEqual(JSON.parse(redis.data[BACKUP]['gs:auctions-w1']), { auctions: [listing('Ann', 23)] });
    assert.equal(redis.data[DONE], '1');
});

test("records without old items, and ones it can't read, stay exactly as they were", async () => {
    // (spacing that writing it again would lose)
    const before = {
        'p:Ann': { inventory: '[ {"slot":0, "kind":34, "count":3} ]', shortcuts: '{ "0":[0,1,34] }' },
        'p:New': { gold: '0' },
        'p:Bad': { inventory: 'not json', equipment: '{"kind":2}', bank: '', shortcuts: '7' },
        'gs:auctions-w1': '[ ]'
    };
    Object.assign(redis.data, structuredClone(before));
    await run();
    assert.deepEqual(redis.data, { ...before, [DONE]: '1' });
});

test('runs once', async () => {
    redis.data[DONE] = '1';
    redis.data['p:Bob'] = { inventory: text([item(0, 2)]) };
    await run();
    assert.deepEqual(JSON.parse(redis.data['p:Bob'].inventory), [item(0, 2)]);
});

test('a record that fails is left alone, and the next start carries on', async () => {
    redis.data['p:Ann'] = { inventory: text([item(0, 3)]) };
    redis.data['p:Bob'] = { inventory: text([item(0, 2)]) };
    redis.failFor = 'p:Bob';
    await run();
    assert.deepEqual(JSON.parse(redis.data['p:Ann'].inventory), []);
    assert.deepEqual(JSON.parse(redis.data['p:Bob'].inventory), [item(0, 2)]);
    assert.equal(redis.data[DONE], undefined);

    redis.failFor = null;
    redis.data['p:Ann'].inventory = text([item(1, 4)]); // saved back meanwhile
    await run();
    assert.deepEqual(JSON.parse(redis.data['p:Bob'].inventory), []);
    assert.deepEqual(JSON.parse(redis.data[BACKUP]['p:Ann']), { inventory: [item(0, 3), item(1, 4)] });
    assert.equal(redis.data[DONE], '1');
});

test('no current item has an old item\'s id', () => {
    // A new item with one of these ids would be taken away as an old one, on
    // any server that hasn't run this yet.
    const items = JSON.parse(readFileSync(new URL('../../../shared/data/items2.json', import.meta.url), 'utf8'));
    assert.deepEqual(items.filter((i) => OLD_KINDS.has(Number(i.id))).map((i) => i.id), []);
});
