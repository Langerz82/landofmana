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

const item = (slot) => ({ slot, kind: 50, count: 1, durability: 900, durabilityMax: 900, experience: 0 });
const DATA = [
    [70, 'AQ', 40],
    {
        name: 'Hero',
        map: { mapIndex: 1, x: 2, y: 3, orientation: 1 },
        stats: { attack: 1 }, exps: { base: 9 }, gold: 30, skills: [0], pStats: { pvpKills: 0 },
        sprites: { armor: 77 }, colors: [0, 0], shortcuts: {}, completeQuests: { 5: { npcid: 1 } }
    },
    [], [], [item(0)], [item(1)], [item(4)]
];

async function save(t, sharedBank) {
    for (const level of ['info', 'warn', 'error']) t.mock.method(console, level, () => {});
    const db = memoryDb();
    if (sharedBank) db.ops.setFields('user', 'alice', { bank: '[]' });
    await new DatabaseLogic(db).savePlayer('alice', 'Hero', structuredClone(DATA));
    return db;
}

test('a save is written whole, in one batch', async (t) => {
    const db = await save(t, true);
    assert.equal(db.batches.length, 1);
    const user = db.ops.getRecord('user', 'alice');
    const player = db.ops.getRecord('player', 'Hero');
    assert.deepEqual([user.gems, user.bank_gold, player.gold_0], ['70', '40', '30']);
    assert.deepEqual(JSON.parse(user.bank), [item(1)]);
    assert.deepEqual(JSON.parse(player.inventory), [item(0)]);
    assert.deepEqual(JSON.parse(player.equipment), [item(4)]);
    assert.deepEqual(JSON.parse(player.completeQuests), { 5: { npcid: 1 } });
    assert.equal(player.newquests, '[]');
    assert.equal(player.bank, undefined);
});

test('an account without a shared bank saves the bank with the character', async (t) => {
    const db = await save(t, false);
    assert.equal(db.ops.getField('user', 'alice', 'bank'), null);
    assert.deepEqual(JSON.parse(db.ops.getField('player', 'Hero', 'bank')), [item(1)]);
});

test('tutorial tips seen are kept with the character, and loaded as a list even with none', async (t) => {
    const db = await save(t, true);
    const logic = new DatabaseLogic(db);
    const tips = async () => (await logic.readPlayerInfo('alice', 'Hero')).tutorialTips;
    assert.deepEqual(await tips(), []); // how the gameserver knows it may send them
    const data = structuredClone(DATA);
    data[1].tutorialTips = ['TUTORIAL_1'];
    await logic.savePlayer('alice', 'Hero', data);
    assert.deepEqual(await tips(), ['TUTORIAL_1']);
    // a gameserver from before this field: what is stored stays
    await logic.savePlayer('alice', 'Hero', structuredClone(DATA));
    assert.deepEqual(await tips(), ['TUTORIAL_1']);
});
