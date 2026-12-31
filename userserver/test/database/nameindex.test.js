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

// Whether a name is taken (database/logic/nameindex.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import NameIndex from '../../js/database/logic/nameindex.js';
import DatabaseLogic from '../../js/database/databaselogic.js';
import { memoryDb } from '../helpers/memorydb.js';

function setup(...names) {
    const stored = new Set(names);
    const reads = { count: 0, fail: false };
    const index = new NameIndex(
        async (n) => stored.has(n),
        async () => {
            reads.count++;
            const all = [...stored];
            await new Promise((r) => setTimeout(r, 5));
            if (reads.fail) throw new Error('no database');
            return all;
        }
    );
    return { stored, reads, index };
}

test('a name is taken whatever its case, and all names are read only once', async () => {
    const { index, reads } = setup('Bob', 'alice');
    const taken = await Promise.all(['Bob', 'bob', 'BOB', 'Alice', 'carol', 'dave'].map((n) => index.isTaken(n)));
    assert.deepEqual(taken, [true, true, true, true, false, false]);
    for (let i = 0; i < 50; i++) await index.isTaken('nobody' + i);
    assert.equal(reads.count, 1);
});

test('a new name counts at once, also while the names are being read', async () => {
    const { index, stored } = setup('Bob');
    const reading = index.isTaken('carol');
    stored.add('Carol');
    index.add('Carol');
    await reading;
    stored.add('Dave');
    index.add('Dave');
    assert.deepEqual([await index.isTaken('carol'), await index.isTaken('DAVE')], [true, true]);
});

test('a deleted name is free again', async () => {
    const { index, stored } = setup('Bob');
    assert.equal(await index.isTaken('bob'), true);
    stored.delete('Bob');
    assert.equal(await index.isTaken('bob'), false);
});

test('names put in the database by hand are found after a while', async (t) => {
    const { index, stored, reads } = setup('Bob');
    await index.isTaken('x');
    stored.add('Eve');
    const now = Date.now();
    t.mock.method(Date, 'now', () => now + 11 * 60 * 1000);
    assert.equal(await index.isTaken('eve'), true);
    assert.equal(reads.count, 2);
});

test('a failed read is an error, and is tried again', async () => {
    const { index, reads } = setup('Bob');
    reads.fail = true;
    await assert.rejects(index.isTaken('bob'), /no database/);
    reads.fail = false;
    assert.equal(await index.isTaken('bob'), true);
});

test('accounts and characters use it', async () => {
    const db = memoryDb();
    db.ops.setAdd('usernames', null, 'Old');
    db.ops.setAdd('playerNames', null, 'Hero');
    const logic = new DatabaseLogic(db);
    const account = { hash: 'h', email: '', isGuest: false, ip: '' };
    assert.equal(await logic.createAccount({ ...account, name: 'old' }), false);
    assert.equal(await logic.createAccount({ ...account, name: 'newbie' }), true);
    assert.equal(await logic.ExistsUsername('NEWBIE'), true);
    assert.equal(await logic.loadAccount('nobody'), null);
    assert.equal(await logic.createPlayer('HERO'), false);
    assert.equal(await logic.createPlayer('Zed'), true);
});
