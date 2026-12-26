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
import { spawnSync } from 'node:child_process';
import DatabaseLogic from '../../js/database/databaselogic.js';
import { openFailedSaves } from '../../js/database/failedsaves.js';
import SaveLog from '../../js/database/savelog.js';
import RedisHandler from '../../js/database/redis/redis.js';
import { memoryDb } from '../helpers/memorydb.js';

const item = (slot) => ({ slot, kind: 50, count: 1, durability: 900, durabilityMax: 900, experience: 0 });
const DATA = [
    [70, 'AQ', 40],
    {
        name: 'Hero', map: { mapIndex: 1, x: 2, y: 3, orientation: 1 },
        stats: { attack: 1 }, exps: { base: 9 }, gold: 30, skills: [0], pStats: { pvpKills: 0 },
        sprites: { armor: 77 }, colors: [0, 0], shortcuts: {}, completeQuests: {}
    },
    [], [], [item(0)], [item(1)], [item(4)]
];
const withGold = (gold) => {
    const data = structuredClone(DATA);
    data[1].gold = gold;
    return data;
};

function setup(t) {
    for (const level of ['info', 'warn', 'error']) t.mock.method(console, level, () => {});
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'failed-'));
    const file = path.join(dir, 'failed_saves_redis.log');
    const generic = path.join(dir, 'failed_saves.log');
    const open = () => openFailedSaves(new SaveLog(generic), RedisHandler.saveLog(file, { redis_port: 6399 }));
    open();
    t.after(() => {
        openFailedSaves(null);
        fs.rmSync(dir, { recursive: true });
    });
    const db = memoryDb();
    db.ops.setFields('user', 'alice', { bank: '[]', players: '["Hero"]', gems: 5 });
    db.ops.setAdd('usernames', null, 'alice');
    const read = (f = file) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
    const linesIn = (f) => read(f).split('\n').filter((l) => l && !l.startsWith('#'));
    const commands = () => linesIn(file);
    const calls = () => linesIn(generic); // the log for any database
    return { db, logic: new DatabaseLogic(db), file, generic, open, read, commands, calls, refuse: (on) => (db.fail = () => on) };
}

test('a failed character save is kept as commands', async (t) => {
    const { logic, refuse, read, commands } = setup(t);
    await logic.savePlayer('alice', 'Hero', withGold(30));
    assert.equal(read(), '');
    refuse(true);
    await assert.rejects(logic.savePlayer('alice', 'Hero', withGold(31)), /refused/);
    assert.match(read(), /-p 6399/);
    assert.match(read(), /### 1 \[account alice\].*refused/);
    assert.ok(commands().includes('HSET p:Hero gold_0 31'));
    assert.ok(commands().includes("HSET p:Hero inventory '" + JSON.stringify([item(0)]) + "'"));
    assert.ok(commands().some((c) => c.startsWith('EVAL ') && c.includes('u:alice p:Hero bank')));
});

test('a retry of the same save, a newer failure, and a save that works', async (t) => {
    const { logic, refuse, read, commands } = setup(t);
    const save = (gold) => logic.savePlayer('alice', 'Hero', withGold(gold));
    refuse(true);
    await assert.rejects(save(31));
    const first = read();
    await assert.rejects(save(31));
    assert.equal(read(), first);
    await assert.rejects(save(32));
    assert.ok(!read().includes('gold_0 31') && commands().includes('HSET p:Hero gold_0 32'));
    refuse(false);
    await save(32); // the same data: nothing was lost
    assert.ok(!read().includes('###'));

    refuse(true);
    await assert.rejects(save(33));
    refuse(false);
    await save(34); // newer data: the old commands must not be run any more
    assert.deepEqual(commands(), []);
    assert.match(read(), /NOT NEEDED ANY MORE/);
    assert.ok(read().includes('# HSET p:Hero gold_0 33'));
});

test('another character of the account makes only the account part outdated', async (t) => {
    const { logic, refuse, commands } = setup(t);
    refuse(true);
    await assert.rejects(logic.savePlayer('alice', 'Hero', withGold(31)));
    refuse(false);
    const mage = withGold(1);
    mage[1].name = 'Mage';
    await logic.savePlayer('alice', 'Mage', mage);
    assert.ok(commands().includes('HSET p:Hero gold_0 31'));
    assert.ok(!commands().some((c) => c.includes('bank_gold')));
});

test('gold and gems are kept one by one, and are never outdated by a save', async (t) => {
    const { logic, refuse, commands, read } = setup(t);
    refuse(true);
    await assert.rejects(logic.addPlayerGoldOffline('Hero', 10));
    await assert.rejects(logic.addPlayerGoldOffline('Hero', 10));
    await assert.rejects(logic.addUserGemsOffline('alice', 7));
    refuse(false);
    await logic.savePlayer('alice', 'Hero', withGold(1));
    await logic.addPlayerGoldOffline('Hero', 5);
    assert.deepEqual(commands(), [
        'HINCRBY p:Hero goldoffline 10', 'HINCRBY p:Hero goldoffline 10', 'HINCRBY u:alice gemsoffline 7'
    ]);
    assert.match(read(), /only once/);
    await logic.deleteAccount('alice', ['Hero']);
    assert.deepEqual(commands(), []);
});

test('auctions, prices, guilds and bans', async (t) => {
    const { logic, refuse, commands } = setup(t);
    const later = Date.now() + 1e6;
    const all = [
        () => logic.saveAuctions('w1', []), () => logic.saveLooks('w1', [1, 2]), () => logic.saveGuilds('w1', '[[1,"Joe\'s"]]'),
        () => logic.saveBans([{ username: 'bob', banTime: later }, { username: 'carl', banTime: 1 }])
    ];
    refuse(true);
    for (const save of all) await assert.rejects(save());
    const text = commands().join('\n');
    assert.match(text, /^SET gs:auctions-w1 '\[\]'$/m);
    assert.match(text, /^SET gs:guilds-w1 '\[\[1,"Joe\\'s"\]\]'$/m);
    assert.match(text, /^HSET gs:looks-w1 prices /m);
    assert.ok(text.includes('HSET us:userbans bob ' + later) && text.includes('HDEL us:userbans carl'));
    refuse(false);
    for (const save of all) await save();
    assert.deepEqual(commands(), []);
});

test('entries from before a restart are known, and the file may be deleted', async (t) => {
    const { logic, refuse, commands, calls, file, open } = setup(t);
    refuse(true);
    await assert.rejects(logic.saveGuilds('w1', 'old'));
    open();
    refuse(false);
    await logic.saveGuilds('w1', 'new');
    assert.deepEqual([...commands(), ...calls()], []);
    refuse(true);
    await assert.rejects(logic.saveGuilds('w1', 'x'));
    fs.rmSync(file);
    refuse(false);
    await logic.saveGuilds('w1', 'y');
    refuse(true);
    await assert.rejects(logic.saveGuilds('w1', 'z'));
    assert.deepEqual(commands(), ['SET gs:guilds-w1 z']);
});

test('the log for any database can be run as it is', async (t) => {
    const { db, logic, refuse, calls } = setup(t);
    const saves = [
        (l) => l.savePlayer('alice', 'Hero', withGold(31)), (l) => l.saveAuctions('w1', []), (l) => l.saveLooks('w1', [1, 2]),
        (l) => l.saveGuilds('w1', '[]'), (l) => l.saveBans([{ username: 'bob', banTime: 9e12 }]),
        (l) => l.addPlayerGoldOffline('Hero', 10), (l) => l.addUserGemsOffline('alice', 7)
    ];
    refuse(true);
    for (const save of saves) await assert.rejects(save(logic));
    refuse(false);
    const run = calls().map((line) => [line.slice(0, line.indexOf(' ')), JSON.parse(line.slice(line.indexOf(' ')))]);
    assert.deepEqual(run.map(([method]) => method), [
        'savePlayer', 'createPlayerNameInUser', 'saveAuctions', 'saveLooks', 'saveGuilds', 'saveBans',
        'addPlayerGoldOffline', 'addUserGemsOffline'
    ]);
    for (const [method, args] of run) await logic[method](...args);
    const user = db.ops.getRecord('user', 'alice');
    assert.deepEqual([user.gems, user.gemsoffline, user.bank_gold], ['70', '7', '40']);
    const hero = db.ops.getRecord('player', 'Hero');
    assert.deepEqual([hero.gold_0, hero.goldoffline], ['31', '10']);
    assert.equal(db.ops.getField('bans', null, 'bob'), String(9e12));
    assert.equal(db.ops.getValue('worldGuilds', 'w1'), '[]');
});

test('two characters of an account: both stay until the account is saved', async (t) => {
    const { logic, refuse, calls } = setup(t);
    const mage = withGold(1);
    mage[1].name = 'Mage';
    refuse(true);
    await assert.rejects(logic.savePlayer('alice', 'Hero', withGold(31)));
    await assert.rejects(logic.savePlayer('alice', 'Mage', mage));
    const names = () => calls().filter((c) => c.startsWith('savePlayer')).map((c) => JSON.parse(c.slice(11))[1]);
    assert.deepEqual(names(), ['Hero', 'Mage']);
    refuse(false);
    await logic.savePlayer('alice', 'Mage', mage);
    assert.deepEqual(names(), []); // Hero's would put the old bank back
});

test('what is still waiting when the server stops is kept', (t) => {
    const { file, generic, commands, calls } = setup(t);
    const url = (f) => JSON.stringify(new URL('../../js/database/' + f, import.meta.url).href);
    const script = `
        const { openFailedSaves, keepIfLost } = await import(${url('failedsaves.js')});
        const SaveLog = (await import(${url('savelog.js')})).default;
        const RedisHandler = (await import(${url('redis/redis.js')})).default;
        openFailedSaves(new SaveLog(${JSON.stringify(generic)}), RedisHandler.saveLog(${JSON.stringify(file)}, {}));
        const stored = () => [['setValue', 'worldGuilds', 'w1', 'data']];
        const logic = () => [['saveGuilds', 'w1', 'data']];
        keepIfLost([{ logic, parts: [{ name: 'guilds of w1', stored }] }], () => new Promise(() => {}));
        process.exit(0);`;
    spawnSync(process.execPath, ['--input-type=module', '-e', script]);
    assert.deepEqual(commands(), ['SET gs:guilds-w1 data']);
    assert.deepEqual(calls(), ['saveGuilds ["w1","data"]']);
});

test('arguments are quoted for redis-cli', (t) => {
    const log = RedisHandler.saveLog(setup(t).file, {});
    const value = (v) => log.commandLines([['setValue', 'worldGuilds', 'k', v]])[0].slice('SET gs:guilds-k '.length);
    assert.equal(value('abc'), 'abc');
    assert.equal(value(''), "''");
    assert.equal(value('{"a":"it\'s"}'), `'{"a":"it\\'s"}'`);
    assert.equal(value('a\\"\n\u00e9'), '"a\\\\\\"\\x0a\\xc3\\xa9"');
});
