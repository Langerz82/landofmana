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
import { memoryDb } from '../helpers/memorydb.js';

function setup(t) {
    for (const level of ['info', 'warn', 'error']) t.mock.method(console, level, () => {});
    const db = memoryDb();
    const { ops } = db;
    for (const [name, chars, cg] of [['alice', ['Hero', 'Mage'], 'cg1'], ['bob', ['Rogue'], 'cg2']]) {
        ops.setAdd('usernames', null, name);
        ops.setFields('user', name, { username: name, crazygames: cg, players: JSON.stringify(chars) });
        ops.setValue('crazyGamesUser', cg, name);
        ops.setValue('loginToken', name + 'token', name);
        ops.setAdd('userLoginTokens', name, name + 'token');
        for (const c of chars) {
            ops.setAdd('playerNames', null, c);
            ops.setFields('player', c, { name: c });
        }
    }
    const left = (name, chars, cg) => [
        ops.setHas('usernames', null, name), ops.exists('user', name), ops.exists('crazyGamesUser', cg),
        ops.exists('loginToken', name + 'token'), ops.exists('userLoginTokens', name),
        ...chars.flatMap((c) => [ops.exists('player', c), ops.setHas('playerNames', null, c)])
    ];
    return {
        db, logic: new DatabaseLogic(db),
        alice: () => left('alice', ['Hero', 'Mage'], 'cg1'), bob: () => left('bob', ['Rogue'], 'cg2')
    };
}

test('a deleted account leaves nothing behind, and others alone', async (t) => {
    const { logic, alice, bob } = setup(t);
    await logic.deleteAccount('alice', ['Hero', 'Mage']);
    assert.ok(alice().every((there) => !there));
    assert.ok(bob().every(Boolean));
});

test('an account is deleted whole or not at all', async (t) => {
    const { db, logic, alice } = setup(t);
    // whichever of its database calls is refused
    let calls = 0;
    for (let refused = 0; refused < 20; refused++) {
        calls = 0;
        db.fail = () => calls++ === refused;
        const done = await logic.deleteAccount('alice', ['Hero', 'Mage']).then(() => true, () => false);
        if (done) {
            assert.equal(calls, refused);
            break;
        }
        assert.ok(alice().every(Boolean), 'after refusing call ' + refused);
    }
    assert.ok(alice().every((there) => !there));
});
