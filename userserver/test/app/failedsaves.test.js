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
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import DatabaseLogic from '../../js/database/databaselogic.js';
import SaveLog from '../../js/database/savelog.js';
import RedisHandler from '../../js/database/redis/redis.js';
import { openFailedSaves } from '../../js/database/failedsaves.js';
import { failedSaves } from '../../js/console/failedsaves.js';
import { setDatabase, worldHandlers } from '../../js/core/context.js';
import { memoryDb } from '../helpers/memorydb.js';

const save = (name, gold, bankGold = 40) => [
    [70, 'AQ', bankGold],
    {
        name, map: { mapIndex: 1, x: 2, y: 3, orientation: 1 },
        stats: { attack: 1 }, exps: { base: 9 }, gold, skills: [0], pStats: { pvpKills: 0 },
        sprites: { armor: 77 }, colors: [0, 0], shortcuts: {}, completeQuests: {}
    },
    [], [], [], [], []
];

function setup(t) {
    const said = [];
    for (const level of ['info', 'warn', 'error']) t.mock.method(console, level, (...args) => said.push(args.join(' ')));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'failed-'));
    const files = ['failed_saves.log', 'failed_saves_redis.log'].map((f) => path.join(dir, f));
    openFailedSaves(new SaveLog(files[0]), RedisHandler.saveLog(files[1], {}));
    const db = memoryDb();
    const logic = new DatabaseLogic(db);
    setDatabase(logic);
    db.ops.setFields('user', 'alice', { bank: '[]', players: '["Hero"]', gems: 5 });
    t.after(() => {
        openFailedSaves(null);
        worldHandlers.length = 0;
        fs.rmSync(dir, { recursive: true });
    });
    const lines = (file) => fs.readFileSync(file, 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
    const fail = async (...saves) => {
        db.fail = () => true;
        for (const s of saves) await assert.rejects(s(logic));
        db.fail = () => false;
    };
    const command = async (...args) => {
        said.length = 0;
        await failedSaves(args);
        return said.join('\n');
    };
    return { db, files, lines: () => files.flatMap(lines), fail, command };
}
const world = (key, extra = {}) => {
    const sent = [];
    const wh = {
        game_server: true, world: { key }, loggedInUsers: new Map(), savingPlayers: new Set(), pendingLogins: new Map(),
        sent, sendMessage: (m) => sent.push(m), ...extra
    };
    worldHandlers.push(wh);
    return wh;
};

test('everything is stored, in order, and leaves both logs', async (t) => {
    const { db, lines, fail, command } = setup(t);
    assert.match(await command(), /none/);
    await fail(
        (l) => l.savePlayer('alice', 'Hero', save('Hero', 31, 1)), (l) => l.savePlayer('alice', 'Mage', save('Mage', 32, 2)),
        (l) => l.addPlayerGoldOffline('Hero', 10), (l) => l.addPlayerGoldOffline('Hero', 10),
        (l) => l.addUserGemsOffline('alice', 7), (l) => l.saveGuilds('w1', '[]')
    );
    assert.match(await command(), /1 \[account alice, character Hero\][^]*2 \[account alice, character Mage\] .*\n.*number 1 is older/);
    assert.match(await command('run', 'all'), /failedsaves: 0 left/);
    assert.deepEqual(lines(), []);
    const { bank_gold, gemsoffline, players } = db.ops.getRecord('user', 'alice');
    assert.deepEqual([bank_gold, gemsoffline, players], ['2', '7', '["Hero","Mage"]']);
    const hero = db.ops.getRecord('player', 'Hero');
    assert.deepEqual([hero.gold_0, hero.goldoffline, db.ops.getField('player', 'Mage', 'gold_0')], ['31', '20', '32']);
    assert.equal(db.ops.getValue('worldGuilds', 'w1'), '[]');
});

test('a character that could not be put on its account\'s list', async (t) => {
    const { db, lines, fail, command } = setup(t);
    await fail((l) => l.createPlayerNameInUser('alice', 'Mage'), (l) => l.createPlayerNameInUser('alice', 'Rogue'));
    assert.match(await command('run', 'all'), /0 left/);
    assert.equal(db.ops.getField('user', 'alice', 'players'), '["Hero","Mage","Rogue"]');
    assert.deepEqual(lines(), []);
});

test('gold entries are stored one by one', async (t) => {
    const { db, lines, fail, command } = setup(t);
    await fail((l) => l.addPlayerGoldOffline('Hero', 10), (l) => l.addPlayerGoldOffline('Hero', 5));
    assert.match(await command('run', '2'), /no such character[^]*2 left/);
    db.ops.setFields('player', 'Hero', { name: 'Hero' });
    assert.match(await command('run', '2'), /2 \[gold for Hero\] stored[^]*1 left/);
    assert.equal(db.ops.getField('player', 'Hero', 'goldoffline'), '5');
    assert.deepEqual(lines(), ['addPlayerGoldOffline ["Hero",10]', 'HINCRBY p:Hero goldoffline 10']);
    assert.match(await command('run', '2'), /no number 2/);
});

test('one that fails again stays in the logs, once', async (t) => {
    const { db, files, fail, command } = setup(t);
    await fail((l) => l.addPlayerGoldOffline('Hero', 10), (l) => l.savePlayer('alice', 'Hero', save('Hero', 31)));
    const before = files.map((f) => fs.readFileSync(f, 'utf8'));
    db.fail = () => true;
    assert.match(await command('run', 'all'), /still in the log[^]*2 left/);
    assert.deepEqual(files.map((f) => fs.readFileSync(f, 'utf8')), before);
});

test('refused while the player is in the game or the gameserver runs', async (t) => {
    const { db, lines, fail, command } = setup(t);
    await fail((l) => l.savePlayer('alice', 'Hero', save('Hero', 31)), (l) => l.saveAuctions('w1', []), (l) => l.saveAuctions('w2', []));
    world('w1').loggedInUsers.set('alice', {});
    const said = await command('run', 'all');
    assert.match(said, /alice is in the game/);
    assert.match(said, /gameserver of w1 is running/);
    assert.match(said, /auctions of w2\] stored[^]*2 left/);
    assert.equal(db.ops.exists('player', 'Hero'), false);
    assert.ok(lines().length > 2);
});

test('a stored ban goes to the gameservers', async (t) => {
    const { fail, command } = setup(t);
    const wh = world('w1');
    const ban = (username) => (l) => l.saveBans([{ username, banTime: Date.now() + 1e6 }]);
    await fail(ban('bob'), ban('carl'));
    await command('run', '1');
    assert.equal(wh.sent.length, 0); // carl's would be lifted
    await command('run', '2');
    assert.deepEqual(wh.sent[0].data.map((b) => b.username).sort(), ['bob', 'carl']);
});

test('lines that can not be read, and other calls, are not run', async (t) => {
    const { db, files, fail, command } = setup(t);
    await fail((l) => l.saveGuilds('w1', 'x'), (l) => l.saveGuilds('w2', 'x'));
    const text = fs.readFileSync(files[0], 'utf8');
    fs.writeFileSync(files[0], text.replace('saveGuilds ["w1","x"]', 'saveGuilds ["w1",').replace('saveGuilds ["w2","x"]', 'deleteAccount ["alice",[]]'));
    assert.match(await command('run', 'all'), /1 \[.*can't be read[^]*2 \[.*can't be read/);
    assert.ok(db.ops.exists('user', 'alice'));
    assert.match(await command('run'), /usage/);
    assert.match(await command('bogus'), /usage/);
});
