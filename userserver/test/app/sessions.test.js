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

// Whole login sessions against an in-memory database: who counts as logged in,
// and that an account's data is never loaded into two places at once.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import bcrypt from 'bcrypt';
import CryptoJS from 'crypto-js';
import { Types } from '../../js/core/common.js';
import {
    DBLogic, setDatabase, setMainConfig, worldHandlers, removeWorldHandler, users
} from '../../js/core/context.js';
import DatabaseLogic from '../../js/database/databaselogic.js';
import { attachPlayerListener } from '../../js/app/connections.js';
import WorldHandler from '../../js/world/worldhandler.js';
import { findReservation, clearReservation } from '../../js/world/reservations.js';
import { runCommand } from '../../js/console/commands.js';
import { memoryDb } from '../helpers/memorydb.js';

const UM = Types.UserMessages;
const PASSWORD = 'x'.repeat(20);
const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');

async function until(what, condition) {
    for (let i = 0; i < 400; i++) {
        if (condition()) return;
        await new Promise((r) => setTimeout(r, 5));
    }
    assert.fail('timed out waiting for: ' + what);
}
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));

let nextIp = 1;
function setup(t) {
    for (const level of ['log', 'info', 'warn', 'error']) t.mock.method(console, level, () => {});
    setMainConfig({ version: 1, user_password: PASSWORD, max_accounts_per_ip_per_hour: 5 });
    const db = memoryDb();
    setDatabase(new DatabaseLogic(db));
    let connect;
    attachPlayerListener(
        { onConnect: (f) => (connect = f), onDisconnect() {}, onError() {}, onRequestStatus() {} },
        { version: 1 },
        { isRunning: true }
    );
    const names = [];
    t.after(() => {
        for (const wh of worldHandlers.slice()) removeWorldHandler(wh);
        users.clear();
        for (const name of names) clearReservation(name);
    });

    const addAccount = async (name, fields = {}) => {
        names.push(name);
        db.ops.setAdd('usernames', null, name);
        db.ops.setFields('user', name, {
            username: name, hash: await bcrypt.hash(sha1(name + 'pw'), 4), salt: '', gems: 100,
            players: '["Hero"]', ipAddresses: '[]', bank: '[]', bank_gold: 0, ...fields
        });
        db.ops.setAdd('playerNames', null, 'Hero');
        db.ops.setFields('player', 'Hero', { name: 'Hero', gold_0: 5, inventory: '[]', equipment: '[]' });
    };
    const addWorld = (key, port = 1342) => {
        const sent = [];
        const conn = { listen(f) { this.deliver = f; }, send: (m) => sent.push(m), disconnect: () => sent.push('disconnect') };
        const wh = new WorldHandler(conn);
        conn.deliver([UM.WU_GAMESERVER_INFO, 'World', 0, 100, '127.0.0.1', port, PASSWORD, key]);
        return { wh, sent, deliver: (m) => conn.deliver(m), loads: () => sent.filter((m) => m[0] === UM.UW_LOAD_PLAYER_DATA) };
    };
    const connectClient = (ip = '10.0.0.' + nextIp++, greet = true) => {
        const conn = {
            sent: [], isClosed: false, _connection: { remoteAddress: ip },
            listen(f) { this.deliver = f; },
            onClose(f) { this.closeHandler = f; },
            send(m) { this.sent.push(m); },
            sendUTF8() {},
            close() { this.closing = true; }
        };
        connect(conn);
        if (greet) conn.deliver([UM.CU_CONNECT_USER]);
        conn.hangUp = () => {
            conn.isClosed = true;
            conn.closeHandler(conn);
        };
        conn.errors = () => conn.sent.filter((m) => m[0] === UM.UC_ERROR).map((m) => m[1]);
        conn.password = (name, pw = 'pw') =>
            Buffer.from(
                CryptoJS.AES.encrypt(JSON.stringify(sha1(name + pw)), conn.hash).toString()
            ).toString('base64');
        conn.loggedIn = () => conn.sent.some((m) => m[0] === UM.UC_PLAYER_SUM);
        return conn;
    };
    const login = async (name, pw) => {
        const c = connectClient();
        c.deliver([UM.CU_LOGIN_USER, name, c.password(name, pw)]);
        await until(name + ' answered', () => c.loggedIn() || c.errors().length > 0);
        return c;
    };
    return { db, addAccount, addWorld, connectClient, login };
}

test('disconnecting during the password check does not lock the account', async (t) => {
    const { addAccount, addWorld, connectClient, login } = setup(t);
    addWorld('w1');
    await addAccount('alice');
    const c = connectClient();
    c.deliver([UM.CU_LOGIN_USER, 'alice', c.password('alice')]);
    c.hangUp();
    await settle();
    assert.equal(users.has('alice'), false);
    assert.ok((await login('alice')).loggedIn());
});

test('SAVE ACCOUNT and entering a world exclude each other', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1');
    await addAccount('guestaaaa1111', { guest: 1, bank_gold: 500 });
    let c = await login('guestaaaa1111');
    // upgrade first, then enter
    c.deliver([UM.CU_UPGRADE_GUEST, 'realname', c.password('realname'), '']);
    c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
    await until('the upgrade', () => c.errors().length > 0);
    await settle();
    assert.deepEqual(c.errors(), ['guestupgraded']);
    assert.equal(world.loads().length, 0);
    assert.equal(db.ops.getField('user', 'realname', 'bank_gold'), '500');

    // enter first, then upgrade -- also from a new connection while the
    // character is loaded but not entered
    await addAccount('guestbbbb2222', { guest: 1 });
    c = await login('guestbbbb2222');
    c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
    c.deliver([UM.CU_UPGRADE_GUEST, 'othername', c.password('othername'), '']);
    await until('the load', () => world.loads().length === 1);
    assert.deepEqual(c.errors(), ['upgradefail']);
    c.hangUp();
    c = await login('guestbbbb2222');
    c.deliver([UM.CU_UPGRADE_GUEST, 'othername', c.password('othername'), '']);
    assert.deepEqual(c.errors(), ['upgradefail']);
    assert.equal(db.ops.exists('user', 'othername'), false);
});

test('a character waiting to enter one world keeps the account out of others', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    const one = addWorld('w1', 1342);
    const two = addWorld('w2', 1343);
    await addAccount('alice');
    let c = await login('alice');
    c.deliver([UM.CU_LOGIN_PLAYER, one.wh.worldId, 0]);
    await until('the load', () => one.loads().length === 1);
    c.hangUp();
    c = await login('alice');
    c.deliver([UM.CU_LOGIN_PLAYER, two.wh.worldId, 0]);
    await until('the refusal', () => c.errors().length > 0);
    assert.deepEqual(c.errors(), ['loggedin']);
    assert.equal(two.loads().length, 0);
    c.hangUp();
    // the same world is fine: the gameserver cancels the first load
    c = await login('alice');
    c.deliver([UM.CU_LOGIN_PLAYER, one.wh.worldId, 0]);
    await until('the second load', () => one.loads().length === 2);
    // once entered, the reservation is over
    one.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
    assert.equal(findReservation('alice'), null);
});

test('players stay logged in while their gameserver reconnects', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    const one = addWorld('w1', 1342);
    addWorld('w2', 1343);
    await addAccount('alice');
    one.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
    one.wh.release('transport close');
    removeWorldHandler(one.wh);
    assert.deepEqual((await login('alice')).errors(), ['loggedin']);
    // back, and she is still in game
    const again = addWorld('w1', 1342);
    again.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
    assert.deepEqual((await login('alice')).errors(), ['loggedin']);
    // closed on purpose: everyone was saved and is out
    again.wh.release('client namespace disconnect');
    removeWorldHandler(again.wh);
    assert.ok((await login('alice')).loggedIn());
});

test('an account in game on two worlds is put out of the older one', (t) => {
    const { db, addWorld } = setup(t);
    const one = addWorld('w1', 1342);
    const two = addWorld('w2', 1343);
    two.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
    one.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
    assert.deepEqual(one.sent.at(-1), [UM.UW_KICK_USER, 'alice']);
    const before = db.batches.length;
    one.wh.handleSavePlayerData(['Hero', [['alice', null, 0, '', 0], {}, [], [], [], [], []], 0]);
    assert.equal(db.batches.length, before);
    clearReservation('alice');
});

test('a full world refuses players', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1');
    await addAccount('alice');
    world.deliver([UM.WU_UPDATE_PLAYER_COUNT, 100, 100]);
    const c = await login('alice');
    c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
    assert.deepEqual(c.errors(), ['full']);
});

test('waiting gems survive a wrong password and arrive with the character', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1');
    await addAccount('alice', { gemsoffline: 1000 });
    assert.deepEqual((await login('alice', 'wrong')).errors(), ['invalidlogin']);
    assert.equal(db.ops.getField('user', 'alice', 'gemsoffline'), '1000');
    const c = await login('alice');
    c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
    await until('the load', () => world.loads().length === 1);
    assert.equal(world.loads()[0][2][0][2], '1100');
    assert.equal(db.ops.getField('user', 'alice', 'gemsoffline'), null);
});

test('sign-ups sent together stop at the limit; a taken name is not counted', async (t) => {
    const { db, addWorld, connectClient, addAccount } = setup(t);
    addWorld('w1');
    await addAccount('taken');
    const ip = '10.9.9.9';
    const signUp = (name) => {
        const c = connectClient(ip);
        c.deliver([UM.CU_CREATE_USER, name, c.password(name)]);
        return c;
    };
    const first = signUp('taken');
    await until('the answer', () => first.errors().length > 0);
    assert.deepEqual(first.errors(), ['userexists']);
    const all = [];
    for (let i = 0; i < 8; i++) all.push(signUp('farm' + i));
    await until('the answers', () => all.every((c) => c.loggedIn() || c.errors().length > 0));
    assert.equal(db.ops.setMembers('usernames').filter((n) => n.startsWith('farm')).length, 5);
    assert.equal(all.filter((c) => c.errors()[0] === 'accountlimit').length, 3);
});

test('the console setpass command sets a password that works', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    addWorld('w1');
    await addAccount('alice');
    const old = db.ops.getField('user', 'alice', 'hash');
    runCommand('setpass Alice newpass', {});
    await until('the new hash', () => db.ops.getField('user', 'alice', 'hash') !== old);
    assert.ok((await login('alice', 'newpass')).loggedIn());
});

test('an old account with no gems stored still gets a number', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1');
    await addAccount('alice');
    db.ops.deleteFields('user', 'alice', 'gems');
    const c = await login('alice');
    c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
    await until('the load', () => world.loads().length === 1);
    assert.equal(world.loads()[0][2][0][2], 2000);
});

test('two gameservers with one world_key are reported', (t) => {
    const { addWorld } = setup(t);
    addWorld('w1', 1342);
    addWorld('w2', 1343);
    const reports = () => console.error.mock.calls.filter((c) => /world_key/.test(c.arguments[0])).length;
    assert.equal(reports(), 0);
    addWorld('w1', 1344);
    assert.equal(reports(), 1);
});

const rejoins = (world) => world.sent.filter((m) => m[0] === UM.UW_PLAYER_REJOIN);
const lose = (world) => {
    world.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
    world.deliver([UM.WU_PLAYER_LOST, 'alice', 'Hero']);
};

test('a player who lost the connection can go back into the same character', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1', 1342);
    await addAccount('alice');
    world.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
    assert.deepEqual((await login('alice')).errors(), ['loggedin']); // really in game
    lose(world);
    const c = await login('alice');
    assert.ok(c.loggedIn());
    assert.deepEqual(world.sent.at(-1), [UM.UW_PLAYER_HOLD, 'alice']);
    c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
    assert.equal(rejoins(world).length, 1);
    assert.equal(world.loads().length, 0); // nothing read from the database
    const [, username, name, key] = rejoins(world)[0];
    world.deliver([UM.WU_PLAYER_LOADED, 'Hero', 'http', '127.0.0.1', 1342]);
    const ready = c.sent.find((m) => m[0] === UM.UC_WORLD_READY);
    assert.deepEqual(ready.slice(1, 4), [username, name, key]);
    // back in: an ordinary session again
    world.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
    c.hangUp();
    assert.deepEqual((await login('alice')).errors(), ['loggedin']);
});

test('...but not into another world or a new character meanwhile', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    const one = addWorld('w1', 1342);
    const two = addWorld('w2', 1343);
    await addAccount('alice');
    lose(one);
    let c = await login('alice');
    c.deliver([UM.CU_LOGIN_PLAYER, two.wh.worldId, 0]);
    assert.deepEqual(c.errors(), ['loggedin']);
    c.hangUp();
    c = await login('alice');
    c.deliver([UM.CU_CREATE_PLAYER, one.wh.worldId, 'Second']);
    assert.deepEqual(c.errors(), ['loggedin']);
    await settle();
    assert.equal(db.ops.exists('player', 'Second'), false);
    assert.equal(two.loads().length + one.loads().length + rejoins(one).length, 0);
});

test('a character that left while its player was choosing loads after its last save', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1', 1342);
    await addAccount('alice');
    const save = () => {
        world.wh.handleSavePlayerData(['Hero', [['alice', null, 0, '', 0], {}, [], [], [], [], []], 0]);
    };
    for (const late of [false, true]) {
        lose(world);
        const c = await login('alice');
        // hold the write back
        const real = DBLogic.savePlayer;
        let write;
        DBLogic.savePlayer = (u, n, d, done) => (write = done);
        if (late) c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]); // asked, then refused
        save();
        world.deliver([UM.WU_PLAYER_LOGGED_IN, 0, 'alice', 'Hero']);
        if (late) world.deliver([UM.WU_REJOIN_FAILED, 'alice', 'Hero']);
        else c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
        const before = world.loads().length;
        await settle(250);
        assert.equal(world.loads().length, before);
        write(null);
        DBLogic.savePlayer = real;
        await until('the load', () => world.loads().length === before + 1);
        assert.deepEqual(c.errors(), []);
        c.hangUp();
        clearReservation('alice');
    }
});

test('a new login takes the place of one left at the character list', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1', 1342);
    await addAccount('alice');
    const old = await login('alice'); // its network drops: nothing is heard of it
    old.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
    const wrong = await login('alice', 'nope');
    assert.deepEqual(wrong.errors(), ['invalidlogin']);
    assert.equal(old.closing, undefined);
    const c = await login('alice');
    assert.deepEqual([c.loggedIn(), c.errors()], [true, []]);
    assert.deepEqual([old.closing, old.errors()], [true, ['loggedin']]);
    old.deliver([UM.CU_UPDATE_EMAIL, 'x@example.com']); // too late
    // the old connection's end takes nothing from the new one
    const before = world.loads().length;
    c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
    old.hangUp();
    await until('the load', () => world.loads().length === before + 1);
    assert.equal(old.errors().length, 1);
    world.deliver([UM.WU_PLAYER_LOADED, 'Hero', 'http', '127.0.0.1', 1342]);
    assert.ok(c.sent.some((m) => m[0] === UM.UC_WORLD_READY));
    // in game is another matter
    world.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
    assert.deepEqual((await login('alice')).errors(), ['loggedin']);
});

test('an account made after a failed login has nothing of the other one', async (t) => {
    const { db, addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1', 1342);
    await addAccount('guestcccc3333', { guest: 1, notices: '["a private notice"]', admin: '1' });
    const c = connectClient();
    c.deliver([UM.CU_LOGIN_USER, 'guestcccc3333', c.password('guestcccc3333', 'nope')]);
    await until('the refusal', () => c.errors().length === 1);
    c.deliver([UM.CU_CREATE_USER, 'newplayer', c.password('newplayer')]);
    await until('the account', () => c.loggedIn());
    assert.equal(db.ops.getField('user', 'newplayer', 'guest'), '0');
    assert.equal(db.ops.getField('user', 'newplayer', 'gems'), '2000');
    assert.deepEqual(c.sent.filter((m) => m[0] === UM.UC_NOTICE), []);
    // the owner still gets it
    const d = connectClient();
    d.deliver([UM.CU_LOGIN_USER, 'guestcccc3333', d.password('guestcccc3333')]);
    await until('the login', () => d.loggedIn());
    assert.deepEqual(d.sent.filter((m) => m[0] === UM.UC_NOTICE), [[UM.UC_NOTICE, 'a private notice']]);
    assert.equal(d.sent.find((m) => m[0] === UM.UC_USER_INFO)[2], 1);
});

test('PLAY AS GUEST that failed does not make the next account a guest', async (t) => {
    const { db, addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1', 1342);
    await addAccount('guestdddd4444', { guest: 1 });
    const c = connectClient();
    c.deliver([UM.CU_CREATE_GUEST, 'guestdddd4444', c.password('guestdddd4444')]);
    await until('the refusal', () => c.errors().length === 1);
    c.deliver([UM.CU_CREATE_USER, 'registered', c.password('registered')]);
    await until('the account', () => c.loggedIn());
    assert.equal(db.ops.getField('user', 'registered', 'guest'), '0');
});

test('the name of a character that never got into the world is free again', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1', 1342);
    await addAccount('alice');
    const locked = () => db.ops.exists('playerNameLock', 'second');
    let c = await login('alice');
    c.deliver([UM.CU_CREATE_PLAYER, 0, 'Second']);
    await until('the load', () => world.loads().length === 1);
    assert.equal(locked(), true);
    c.hangUp(); // before the gameserver has answered
    await settle();
    assert.equal(locked(), false);

    c = await login('alice');
    c.deliver([UM.CU_CREATE_PLAYER, 0, 'Second']);
    await until('the load', () => world.loads().length === 2);
    world.deliver([UM.WU_PLAYER_LOADED, 'Second', 'http', '127.0.0.1', 1342]);
    c.hangUp(); // on its way in: the name is theirs
    await settle();
    assert.equal(locked(), true);
});

test('a world that has just gone is answered at once', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1', 1342);
    await addAccount('alice');
    const c = await login('alice');
    world.wh.connection.isClosed = true;
    c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
    await until('the answer', () => c.errors().length > 0);
    assert.deepEqual([c.errors(), c.closing], [['noserver'], true]);
});

test('connections that do nothing are closed', async (t) => {
    const { addAccount, addWorld, connectClient, login } = setup(t);
    addWorld('w1', 1342);
    await addAccount('alice');
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const silent = connectClient(undefined, false);
    const idle = connectClient();
    t.mock.timers.tick(31 * 1000);
    assert.deepEqual([silent.closing, idle.closing], [true, undefined]);
    t.mock.timers.tick(31 * 60 * 1000);
    assert.equal(idle.closing, true);
    t.mock.timers.reset();
    assert.ok((await login('alice')).loggedIn());
});

const SAVE = () => ['Hero', [['alice', null, 0, '', 0], {}, [], [], [], [], []], 0];

test('a save the database refuses is tried again, and the account waits for it', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1', 1342);
    await addAccount('alice');
    world.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
    const saves = [];
    t.mock.method(DBLogic, 'savePlayer', (u, n, d, done) => saves.push(done));
    t.mock.timers.enable({ apis: ['setTimeout'] });
    world.wh.handleSavePlayerData(SAVE());
    world.deliver([UM.WU_PLAYER_LOGGED_IN, 0, 'alice', 'Hero']);
    saves[0](new Error('MISCONF'));
    t.mock.timers.tick(5000);
    assert.equal(saves.length, 2);
    assert.equal(world.wh.loggedInUsers.has('alice'), true);
    assert.equal(world.wh.playerSavesInFlight, 1);
    saves[1](null);
    assert.equal(world.wh.loggedInUsers.has('alice'), false);
    assert.equal(world.wh.playerSavesInFlight, 0);
    // a newer save makes the old one pointless
    world.wh.handleSavePlayerData(SAVE());
    saves[2](new Error('MISCONF'));
    world.wh.handleSavePlayerData(SAVE());
    saves[3](null);
    t.mock.timers.tick(60 * 1000);
    assert.equal(saves.length, 4);
    assert.equal(world.wh.playerSavesInFlight, 0);
    // and it isn't tried for ever
    world.wh.handleSavePlayerData(SAVE());
    for (let i = 4; i < saves.length; i++) {
        saves[i](new Error('MISCONF'));
        t.mock.timers.tick(5000);
    }
    assert.equal(saves.length, 9);
    assert.equal(world.wh.playerSavesInFlight, 0);
    t.mock.timers.reset();
    assert.ok((await login('alice')).loggedIn());
});

test('a gameserver closing down hears when its data was not saved', (t) => {
    const { addWorld } = setup(t);
    const world = addWorld('w1', 1342);
    t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
    const answer = () => world.sent.filter((m) => m[0] === UM.UW_WORLD_SAVED).at(-1);
    for (const err of [new Error('OOM'), null]) {
        t.mock.method(DBLogic, 'saveGuilds', (key, json, done) => done(key, !err, err));
        world.deliver([UM.WU_WORLD_SAVE_REQUEST]);
        world.deliver([UM.WU_SAVE_GUILDS, '[]']);
        world.deliver([UM.WU_WORLD_SAVE_DONE]);
        t.mock.timers.tick(300);
        assert.deepEqual(answer(), [UM.UW_WORLD_SAVED, err ? 0 : 1]);
    }
});

test('credits for a deleted account or character are not left for the next of that name', async (t) => {
    const { db, addAccount, addWorld } = setup(t);
    const world = addWorld('w1', 1342);
    await addAccount('alice', { invitedBy: 'gone' });
    world.deliver([UM.WU_ADD_PLAYER_GOLD, 'Deleted', 500]);
    world.deliver([UM.WU_ADD_PLAYER_GOLD, 'Hero', 500]);
    const save = SAVE();
    save[1][1] = { name: 'Hero', exps: { base: 9e7 } };
    world.wh.handleSavePlayerData(save);
    await settle();
    assert.equal(db.ops.exists('player', 'Deleted'), false);
    assert.equal(db.ops.getField('player', 'Hero', 'goldoffline'), '500');
    assert.equal(db.ops.getField('user', 'alice', 'invitedBy'), null);
    assert.equal(db.ops.exists('user', 'gone'), false);
});

test('a refused packet is not logged whole', async (t) => {
    const { addWorld, connectClient } = setup(t);
    addWorld('w1', 1342);
    for (const action of [UM.CU_CREATE_USER, 999]) {
        const c = connectClient();
        let logged = 0;
        for (const level of ['log', 'info', 'warn', 'error'])
            console[level].mock.mockImplementation((...a) => (logged += a.join(' ').length));
        c.deliver([action, 'x'.repeat(500000)]);
        assert.equal(c.closing, true);
        assert.ok(logged < 20000, 'logged ' + logged);
    }
});

test('requests for a new password sent together get one e-mail', async (t) => {
    const { addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1', 1342);
    await addAccount('alice', { email: 'alice@example.com' });
    setMainConfig({ version: 1, user_password: PASSWORD, smtp_host: 'mail', mail_from: 'a@b.c' });
    let mails = 0;
    // (the copy services/mailer.js uses)
    t.mock.method(createRequire(import.meta.url)('nodemailer'), 'createTransport', () => ({
        sendMail: (mail, done) => { mails++; setTimeout(() => done(null), 30); }
    }));
    const ask = () => connectClient().deliver([UM.CU_FORGOT_PASSWORD, 'alice', 'alice@example.com']);
    ask();
    ask();
    ask();
    await until('an e-mail', () => mails > 0);
    await settle(300);
    ask(); // and then the cooldown
    await settle(300);
    assert.equal(mails, 1);
});
