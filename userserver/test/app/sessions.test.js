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
import { createRequire } from 'node:module';
import { DBLogic, setMainConfig, removeWorldHandler, users } from '../../js/core/context.js';
import { withDefaults } from '../../js/app/config.js';
import { findReservation, clearReservation } from '../../js/world/reservations.js';
import { runCommand } from '../../js/console/commands.js';
import { UM, PASSWORD, until, settle, setup } from '../helpers/sessions.js';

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

// The wait for the world they are in must not end because its link did.
test('an account waiting to leave one world stays out of another while the link is down', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    const one = addWorld('w1', 1342);
    const two = addWorld('w2', 1343);
    await addAccount('alice');
    // The key for world one is used only after a second login.
    const first = await login('alice');
    first.deliver([UM.CU_LOGIN_PLAYER, one.wh.worldId, 0]);
    await until('the load', () => one.loads().length === 1);
    one.deliver([UM.WU_PLAYER_LOADED, 'Hero', 'http', '127.0.0.1', 1342]);
    first.hangUp();
    const c = await login('alice');
    one.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
    c.deliver([UM.CU_LOGIN_PLAYER, two.wh.worldId, 0]);
    await settle();
    one.wh.release('transport close');
    removeWorldHandler(one.wh);
    await settle(250);
    assert.equal(two.loads().length, 0);
    // Back, and the player is still in it; then they leave.
    const back = addWorld('w1', 1342);
    await settle(40);
    back.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
    await settle(250);
    assert.equal(two.loads().length, 0);
    back.deliver([UM.WU_PLAYER_LOGGED_IN, 0, 'alice', 'Hero']);
    await until('the load into world two', () => two.loads().length === 1);
});

test('SAVE ACCOUNT the database refuses leaves the guest account as it was', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    addWorld('w1');
    await addAccount('guestaaaa1111', { guest: 1, bank_gold: 500 });
    const before = db.ops.getRecord('user', 'guestaaaa1111');
    const c = await login('guestaaaa1111');
    const upgrade = () => c.deliver([UM.CU_UPGRADE_GUEST, 'realname', c.password('realname'), '']);
    db.fail = (name, args) => JSON.stringify([name, args]).includes('"guest":0');
    upgrade();
    await until('an answer', () => c.errors().length === 1);
    await settle();
    assert.deepEqual([c.errors()[0], db.ops.exists('user', 'realname')], ['upgradefail', false]);
    assert.equal(db.ops.getRecord('user', 'guestaaaa1111').hash, before.hash);
    db.fail = () => false;
    upgrade();
    await until('the upgrade', () => c.errors().length === 2);
    assert.equal(c.errors()[1], 'guestupgraded');
    assert.equal(db.ops.getField('user', 'realname', 'bank_gold'), '500');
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
    assert.equal(db.ops.getField('user', 'alice', 'gemsoffline'), '0');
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
    const c = await login('alice', 'newpass');
    assert.ok(c.loggedIn());
    c.hangUp();

    const second = db.ops.getField('user', 'alice', 'hash');
    runCommand('setpass alice two  words', {});
    await until('the next hash', () => db.ops.getField('user', 'alice', 'hash') !== second);
    assert.ok((await login('alice', 'two  words')).loggedIn());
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
        DBLogic.savePlayer = () => new Promise((resolve) => (write = resolve));
        if (late) c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]); // asked, then refused
        save();
        world.deliver([UM.WU_PLAYER_LOGGED_IN, 0, 'alice', 'Hero']);
        if (late) world.deliver([UM.WU_REJOIN_FAILED, 'alice', 'Hero']);
        else c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
        const before = world.loads().length;
        await settle(250);
        assert.equal(world.loads().length, before);
        write();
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
    const tick = async () => {
        for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
    };
    // saves[i](err): answers the i-th write
    t.mock.method(DBLogic, 'savePlayer', () => new Promise((resolve, reject) => {
        saves.push(async (err) => {
            if (err) reject(err);
            else resolve();
            await new Promise((r) => setImmediate(r));
        });
    }));
    t.mock.timers.enable({ apis: ['setTimeout'] });
    world.wh.handleSavePlayerData(SAVE());
    world.deliver([UM.WU_PLAYER_LOGGED_IN, 0, 'alice', 'Hero']);
    await saves[0](new Error('MISCONF'));
    t.mock.timers.tick(5000);
    await tick();
    assert.equal(saves.length, 2);
    assert.equal(world.wh.loggedInUsers.has('alice'), true);
    assert.equal(world.wh.pendingWrites.size, 1);
    await saves[1](null);
    await tick();
    assert.equal(world.wh.loggedInUsers.has('alice'), false);
    assert.equal(world.wh.pendingWrites.size, 0);
    // a newer save makes the old one pointless
    world.wh.handleSavePlayerData(SAVE());
    await saves[2](new Error('MISCONF'));
    world.wh.handleSavePlayerData(SAVE());
    await saves[3](null);
    t.mock.timers.tick(60 * 1000);
    await tick();
    assert.equal(saves.length, 4);
    assert.equal(world.wh.pendingWrites.size, 0);
    // and it isn't tried for ever
    world.wh.handleSavePlayerData(SAVE());
    for (let i = 4; i < saves.length; i++) {
        await saves[i](new Error('MISCONF'));
        t.mock.timers.tick(5000);
        await tick();
    }
    assert.equal(saves.length, 9);
    assert.equal(world.wh.pendingWrites.size, 0);
    t.mock.timers.reset();
    assert.ok((await login('alice')).loggedIn());
});

test('a gameserver closing down hears when its data was not saved', async (t) => {
    const { addWorld } = setup(t);
    const world = addWorld('w1', 1342);
    t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
    const answer = () => world.sent.filter((m) => m[0] === UM.UW_WORLD_SAVED).at(-1);
    for (const err of [new Error('OOM'), null]) {
        t.mock.method(DBLogic, 'saveGuilds', async () => {
            if (err) throw err;
        });
        world.deliver([UM.WU_WORLD_SAVE_REQUEST]);
        world.deliver([UM.WU_SAVE_GUILDS, '[]']);
        world.deliver([UM.WU_WORLD_SAVE_DONE]);
        await new Promise((r) => setImmediate(r));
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
    setMainConfig(withDefaults({ version: 1, user_password: PASSWORD, smtp_host: 'mail', mail_from: 'a@b.c' }));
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

test('a new character finds the gold already in the account bank', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1', 1342);
    await addAccount('alice', { bank_gold: 750 });
    const c = await login('alice');
    c.deliver([UM.CU_CREATE_PLAYER, 0, 'Second']);
    await until('the character', () => world.loads().length === 1);
    assert.equal(world.loads()[0][2][1].bankGold, 750);
});

test('an account waits for its last save when the world it was on is gone', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    const w1 = addWorld('w1', 1342);
    const w2 = addWorld('w2', 1343);
    await addAccount('alice');
    let saved;
    t.mock.method(DBLogic, 'savePlayer', () => new Promise((resolve) => (saved = resolve)));
    w1.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
    w1.wh.handleSavePlayerData(SAVE());
    w1.deliver([UM.WU_PLAYER_LOGGED_IN, 0, 'alice', 'Hero']);
    w1.wh.release('client namespace disconnect');
    removeWorldHandler(w1.wh);
    const c = await login('alice');
    c.deliver([UM.CU_LOGIN_PLAYER, w2.wh.worldId, 0]);
    await settle(300);
    assert.equal(w2.loads().length, 0);
    saved();
    await until('the character', () => w2.loads().length === 1);
});

test('offline gold that can not be added at a load waits for the next one', async (t) => {
    const { db, addAccount } = setup(t);
    await addAccount('alice');
    db.ops.setFields('player', 'Hero', { goldoffline: 40 });
    db.fail = (name, args) => name === 'batch' && JSON.stringify(args).includes('"gold_0":');
    assert.equal((await DBLogic.loadPlayerInfo('alice', 'Hero')).gold, 5);
    assert.equal(db.ops.getField('player', 'Hero', 'goldoffline'), '40');
    db.fail = () => false;
    assert.equal((await DBLogic.loadPlayerInfo('alice', 'Hero')).gold, 45);
    assert.equal(db.ops.getField('player', 'Hero', 'gold_0'), '45');
    assert.equal(db.ops.getField('player', 'Hero', 'goldoffline'), '0');
});

test('offline gold the character has no room for waits for a load with room', async (t) => {
    const { db, addAccount } = setup(t);
    await addAccount('alice');
    db.ops.setFields('player', 'Hero', { gold_0: 999999990, goldoffline: 40 });
    assert.equal((await DBLogic.loadPlayerInfo('alice', 'Hero')).gold, 999999999);
    assert.equal(db.ops.getField('player', 'Hero', 'goldoffline'), '31');
    assert.equal((await DBLogic.loadPlayerInfo('alice', 'Hero')).gold, 999999999);
    db.ops.setFields('player', 'Hero', { gold_0: 100 });
    assert.equal((await DBLogic.loadPlayerInfo('alice', 'Hero')).gold, 131);
    assert.equal(db.ops.getField('player', 'Hero', 'goldoffline'), '0');
});

// The key of the first login stays good until the gameserver has the copy that
// the second one loads.
for (const [when, late] of [['after', false], ['while', true]]) {
    test('offline gold and gems are kept when the player enters with an older copy ' + when + ' they are added', async (t) => {
        const { db, addAccount, addWorld, login } = setup(t);
        const world = addWorld('w1');
        await addAccount('alice');
        const enter = async (loads) => {
            const c = await login('alice');
            c.deliver([UM.CU_LOGIN_PLAYER, world.wh.worldId, 0]);
            await until('a load', () => world.loads().length === loads || late);
            return c;
        };
        const waiting = () => [
            db.ops.getField('player', 'Hero', 'goldoffline'), db.ops.getField('user', 'alice', 'gemsoffline')
        ].map(Number);
        const first = await enter(1);
        await until('the first load', () => world.loads().length === 1);
        world.deliver([UM.WU_PLAYER_LOADED, 'Hero', 'http', '127.0.0.1', 1342]);
        first.hangUp();
        // sold, and rewarded, meanwhile
        await DBLogic.addPlayerGoldOffline('Hero', 45);
        await DBLogic.addUserGemsOffline('alice', 7);
        const moved = t.mock.method(DBLogic, 'moveOfflineGold');
        await enter(2);
        if (late) await until('the gold on its way', () => moved.mock.callCount() === 1);
        world.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
        await settle();
        assert.deepEqual(waiting(), [45, 7]);
        // Out again; its save wrote what the first copy had.
        db.ops.setFields('player', 'Hero', { gold_0: 5 });
        db.ops.setFields('user', 'alice', { gems: 100 });
        world.deliver([UM.WU_PLAYER_LOGGED_IN, 0, 'alice', 'Hero']);
        const before = world.loads().length;
        await enter(before + 1);
        await until('the last load', () => world.loads().length === before + 1);
        const [, , [account, player]] = world.loads().at(-1);
        assert.deepEqual([player.gold, Number(account[2])], [50, 107]);
        world.deliver([UM.WU_PLAYER_LOADED, 'Hero', 'http', '127.0.0.1', 1342]);
        world.deliver([UM.WU_PLAYER_LOGGED_IN, 1, 'alice', 'Hero']);
        await settle();
        assert.deepEqual(waiting(), [0, 0]); // the newest copy: not given twice
    });
}

test('the answer to an earlier load does not count for one still being read', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1');
    await addAccount('alice');
    const first = await login('alice');
    first.deliver([UM.CU_LOGIN_PLAYER, world.wh.worldId, 0]);
    await until('the first load', () => world.loads().length === 1);
    first.hangUp();
    const c = await login('alice');
    const ready = () => c.sent.filter((m) => m[0] === UM.UC_WORLD_READY).length;
    let read;
    const { loadQuests } = DBLogic;
    t.mock.method(DBLogic, 'loadQuests', async (name) => {
        await new Promise((resolve) => (read = resolve));
        return loadQuests.call(DBLogic, name);
    });
    c.deliver([UM.CU_LOGIN_PLAYER, world.wh.worldId, 0]);
    await until('the second load under way', () => read);
    world.deliver([UM.WU_PLAYER_LOADED, 'Hero', 'http', '127.0.0.1', 1342]);
    assert.equal(ready(), 0);
    read();
    await until('the second load', () => world.loads().length === 2);
    world.deliver([UM.WU_PLAYER_LOADED, 'Hero', 'http', '127.0.0.1', 1342]);
    assert.equal(ready(), 1);
});

test('a refused save that a newer one replaced does not count as a failed one', async (t) => {
    const { addAccount, addWorld } = setup(t);
    const { wh } = addWorld('w1', 1342);
    await addAccount('alice');
    const saves = [];
    t.mock.method(DBLogic, 'savePlayer', () => new Promise((resolve, reject) => saves.push({ resolve, reject })));
    wh.sendWorldSave();
    wh.handleSavePlayerData(SAVE());
    wh.handleSavePlayerData(SAVE());
    wh.handleWorldSaveDone();
    saves[0].reject(new Error('OOM'));
    saves[1].resolve();
    await until('both writes', () => wh.isWorldSaved());
    assert.equal(wh.saveFailed, false);
});

test('a ban the database refused is not taken back from the gameserver that sent it', async (t) => {
    const { db, addWorld } = setup(t);
    const world = addWorld('w1', 1342);
    await settle();
    const lists = () => world.sent.filter((m) => m[0] === UM.UW_LOAD_USER_BANS).length;
    const before = lists();
    const ban = [[{ username: 'mallory', banTime: Date.now() + 1e6 }]];
    db.fail = (name) => name === 'batch';
    world.wh.handleSaveUserBans(ban);
    await settle();
    assert.equal(lists(), before);
    db.fail = () => false;
    world.wh.handleSaveUserBans(ban);
    await settle();
    assert.equal(lists(), before + 1);
});

test('gems given while away are kept for next time when they cannot be added', async (t) => {
    const { db, addAccount } = setup(t);
    await addAccount('alice', { gems: 'odd', gemsoffline: 1000 });
    assert.equal((await DBLogic.loadPlayerUserInfo('alice', { gems: 5 }))[0], 5);
    assert.equal(db.ops.getField('user', 'alice', 'gemsoffline'), '1000');
});

test('a client that sends anything but hello is disconnected', (t) => {
    const c = setup(t).connectClient(undefined, false);
    for (let i = 0; i < 5; i++) c.deliver([999]);
    assert.ok(!c.closing);
    c.deliver([999]);
    assert.ok(c.closing);
});

test('no temporary password is e-mailed that was not stored, and one not sent is not kept', async (t) => {
    const { db, addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1');
    setMainConfig(withDefaults({ version: 1, user_password: PASSWORD, smtp_host: 'mail2', mail_from: 'a@b.c' }));
    const steps = [];
    const hash = (name) => db.ops.getField('user', name, 'resetHash');
    let failMail = false;
    t.mock.method(createRequire(import.meta.url)('nodemailer'), 'createTransport', () => ({
        sendMail: (mail, done) => {
            const name = /^Hello (\w+)/.exec(mail.text)[1];
            steps.push([name, !!hash(name)]);
            setImmediate(done, failMail ? new Error('no such mailbox') : null);
        }
    }));
    const ask = async (name) => {
        connectClient().deliver([UM.CU_FORGOT_PASSWORD, name, name + '@example.com']);
        await settle(400);
    };
    for (const name of ['anna', 'bert', 'carl']) await addAccount(name, { email: name + '@example.com' });
    await ask('anna');
    assert.deepEqual(steps, [['anna', true]]); // stored by the time it goes out
    assert.ok(hash('anna'));

    db.fail = (name, args) => name === 'batch' && JSON.stringify(args).includes('resetHash');
    await ask('bert');
    assert.equal(steps.length, 1);

    db.fail = () => false;
    failMail = true;
    await ask('carl');
    assert.equal(steps.length, 2);
    assert.equal(hash('carl'), null);
});
