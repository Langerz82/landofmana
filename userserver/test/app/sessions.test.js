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
    const connectClient = (ip = '10.0.0.' + nextIp++) => {
        const conn = {
            sent: [], isClosed: false, _connection: { remoteAddress: ip },
            listen(f) { this.deliver = f; },
            onClose(f) { this.closeHandler = f; },
            send(m) { this.sent.push(m); },
            sendUTF8() {},
            close() { this.closing = true; }
        };
        connect(conn);
        conn.deliver([UM.CU_CONNECT_USER]);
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
