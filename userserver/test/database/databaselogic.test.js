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
import DatabaseLogic from '../../js/database/databaselogic.js';
import { PLAYER_GOLD_MAX, GEMS_MAX } from '../../js/database/limits.js';

// A stand-in for redis/redis.js holding records only. Replies arrive later,
// as they do from Redis, so overlapping calls really overlap.
function setup(t, records) {
    for (const level of ['info', 'warn', 'error']) t.mock.method(console, level, () => {});
    const at = (c, id) => (records[c + ':' + id] ??= {});
    const db = {
        getField: (c, id, f, cb) => setImmediate(() => cb(null, at(c, id)[f] ?? null)),
        setFields: (c, id, values, cb) =>
            setImmediate(() => {
                for (const [k, v] of Object.entries(values)) at(c, id)[k] = String(v);
                if (cb) cb(null, 0);
            })
    };
    return new DatabaseLogic(db);
}
const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

test('gold changes made at the same moment are all counted', async (t) => {
    const records = { 'player:Alice': { gold_0: '100' } };
    const logic = setup(t, records);
    for (const n of [10, 20, -5]) logic.modifyGold('Alice', n, 0);
    await settle();
    assert.equal(records['player:Alice'].gold_0, '125');
});

test('gold and gems stay between 0 and their caps', async (t) => {
    const records = { 'player:Alice': { gold_0: '5' }, 'user:alice': { gems: '5' } };
    const logic = setup(t, records);
    logic.modifyGold('Alice', -50, 0);
    logic.modifyGems('alice', GEMS_MAX + 1);
    await settle();
    assert.equal(records['player:Alice'].gold_0, '0');
    assert.equal(records['user:alice'].gems, String(GEMS_MAX));
    logic.modifyGold('Alice', PLAYER_GOLD_MAX + 1, 0);
    await settle();
    assert.equal(records['player:Alice'].gold_0, String(PLAYER_GOLD_MAX));
});

test('a stored value that is not a number is left alone', async (t) => {
    const records = { 'player:Alice': { gold_0: 'oops' } };
    const logic = setup(t, records);
    logic.modifyGold('Alice', 5, 0);
    await settle();
    assert.equal(records['player:Alice'].gold_0, 'oops');
});

test('notices added at the same moment are all kept', async (t) => {
    const records = {};
    const logic = setup(t, records);
    logic.addUserNotice('alice', 'one');
    logic.addUserNotice('alice', 'two');
    await settle();
    assert.deepEqual(JSON.parse(records['user:alice'].notices), ['one', 'two']);
});
