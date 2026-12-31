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

// Every way of logging in, and the account actions of the character screen:
// what the client is told, and what is stored.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { setMainConfig, users } from '../../js/core/context.js';
import { withDefaults } from '../../js/app/config.js';
import { rewardInviteIfDue } from '../../js/services/invites.js';
import { UM, PASSWORD, sha1, until, settle, setup } from '../helpers/sessions.js';

const HOUR = 3600 * 1000;
const answered = (c, n = 1) => until('answer ' + n, () => c.answers().length >= n);
const matches = async (stored, value) => /^\$2/.test(stored) && bcrypt.compare(value, stored);

test('three wrong passwords close the connection', async (t) => {
    const { addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1');
    await addAccount('alice');
    const c = connectClient();
    for (let i = 1; i <= 3; i++) {
        c.deliver([UM.CU_LOGIN_USER, 'alice', c.password('alice', 'nope')]);
        await answered(c, i);
    }
    assert.deepEqual(c.answers(), [['invalidlogin', 2], ['invalidlogin', 1], ['invalidlogin', 0]]);
    assert.equal(c.closing, true);
});

test('an unknown username is answered like a wrong password', async (t) => {
    const { addWorld, login, connectClient } = setup(t);
    addWorld('w1');
    assert.deepEqual((await login('nobody')).answers(), [['invalidlogin', 2]]);
    const c = connectClient();
    c.deliver([UM.CU_LOGIN_USER, 'no-name!', c.password('x')]);
    assert.deepEqual(c.answers(), [['invalidname']]);
});

test('an unreadable password is a wrong password', async (t) => {
    const { addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1');
    await addAccount('alice');
    const c = connectClient();
    c.deliver([UM.CU_LOGIN_USER, 'alice', 'A'.repeat(120)]);
    await answered(c);
    assert.deepEqual(c.answers(), [['invalidlogin', 2]]);
});

test('ten failures from one address block that address for the account', async (t) => {
    const { addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1');
    await addAccount('blocked');
    const ip = '10.8.8.8';
    for (let i = 0; i < 10; i++) {
        const c = connectClient(ip);
        c.deliver([UM.CU_LOGIN_USER, 'blocked', c.password('blocked', 'nope')]);
        await answered(c);
    }
    const c = connectClient(ip);
    c.deliver([UM.CU_LOGIN_USER, 'blocked', c.password('blocked')]);
    assert.deepEqual([c.answers(), c.closing], [[['invalidlogin', 0]], true]);
});

test('an account guessed at from many addresses lets in only the ones it knows', async (t) => {
    const { addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1');
    await addAccount('hunted', { ipAddresses: '["10.7.7.7"]' });
    for (let i = 0; i < 20; i++) {
        const c = connectClient('10.6.6.' + i);
        c.deliver([UM.CU_LOGIN_USER, 'hunted', c.password('hunted', 'nope')]);
        await answered(c);
    }
    const stranger = connectClient('10.5.5.5');
    stranger.deliver([UM.CU_LOGIN_USER, 'hunted', stranger.password('hunted')]);
    await answered(stranger);
    assert.deepEqual([stranger.answers(), stranger.closing], [[['invalidlogin']], true]);
    assert.equal(stranger.sent.filter((m) => m[0] === UM.UC_NOTICE).length, 1);
    const owner = connectClient('10.7.7.7');
    owner.deliver([UM.CU_LOGIN_USER, 'hunted', owner.password('hunted')]);
    await until('the login', () => owner.loggedIn());
});

test('an address that guesses at many accounts lets in only those that know it', async (t) => {
    const { addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1');
    await addAccount('regular', { ipAddresses: '["2001:db8:5:5::1"]' });
    await addAccount('other');
    // (one IPv6 network counts as one address)
    for (let i = 0; i < 50; i++) {
        const c = connectClient('2001:db8:5:5::' + (i + 10).toString(16));
        c.deliver([UM.CU_LOGIN_USER, 'name' + i, c.password('name' + i, 'password1')]);
        await answered(c);
        assert.deepEqual(c.answers(), [['invalidlogin', 2]], 'try ' + i);
    }
    const guess = connectClient('2001:db8:5:5::99');
    guess.deliver([UM.CU_LOGIN_USER, 'other', guess.password('other')]);
    await answered(guess);
    assert.deepEqual([guess.answers(), guess.closing], [[['invalidlogin']], true]);
    const regular = connectClient('2001:db8:5:5::7');
    regular.deliver([UM.CU_LOGIN_USER, 'regular', regular.password('regular')]);
    await until('the login of who plays there', () => regular.loggedIn());
    const elsewhere = connectClient('2001:db8:5:6::1');
    elsewhere.deliver([UM.CU_LOGIN_USER, 'other', elsewhere.password('other')]);
    await until('the login from elsewhere', () => elsewhere.loggedIn());
});

test('a banned account hears of it only with the right password', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    addWorld('w1');
    await addAccount('alice', { banTime: Date.now(), banDuration: HOUR });
    assert.deepEqual((await login('alice', 'nope')).answers(), [['invalidlogin', 2]]);
    const c = await login('alice');
    assert.deepEqual([c.answers(), c.closing], [[['ban']], true]);
    // the ban list every gameserver shares
    await addAccount('bob');
    db.ops.setFields('bans', null, { bob: Date.now() + HOUR });
    assert.deepEqual((await login('bob')).answers(), [['ban']]);
    db.ops.setFields('bans', null, { bob: Date.now() - HOUR });
    assert.ok((await login('bob')).loggedIn());
});

test('an old sha1 password works and becomes bcrypt', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    addWorld('w1');
    const old = sha1(sha1('alicepw') + 'salty');
    await addAccount('alice', { hash: old, salt: 'salty' });
    assert.deepEqual((await login('alice', 'nope')).answers(), [['invalidlogin', 2]]);
    assert.equal(db.ops.getField('user', 'alice', 'hash'), old);
    (await login('alice')).hangUp();
    await until('the new hash', () => db.ops.getField('user', 'alice', 'hash') !== old);
    assert.ok(await matches(db.ops.getField('user', 'alice', 'hash'), sha1('alicepw')));
    assert.equal(db.ops.getField('user', 'alice', 'salt'), '');
    assert.ok((await login('alice')).loggedIn());
});

test('a renamed account: the old name is asked for, then the password moves', async (t) => {
    const { db, addAccount, addWorld, connectClient, login } = setup(t);
    addWorld('w1');
    await addAccount('bob', { hash: await bcrypt.hash(sha1('b&amp;bpw'), 4), legacy_name: 'b&amp;b' });
    const c = connectClient();
    c.deliver([UM.CU_LOGIN_USER, 'bob', c.password('bob')]);
    await answered(c);
    assert.deepEqual(c.answers(), [['legacyname', 'b&amp;b', 'b&b']]);
    c.deliver([UM.CU_LOGIN_USER, 'bob', c.password('bob', 'nope'), [c.password('b&amp;b', 'nope'), c.password('b&b', 'nope')]]);
    await answered(c, 2);
    assert.deepEqual(c.answers()[1], ['invalidlogin', 2]);
    c.deliver([UM.CU_LOGIN_USER, 'bob', c.password('bob'), [c.password('b&b'), c.password('b&amp;b')]]);
    await until('the login', () => c.loggedIn());
    await settle();
    assert.equal(db.ops.getField('user', 'bob', 'legacy_name'), null);
    c.hangUp();
    assert.ok((await login('bob')).loggedIn());
});

test('a renamed account whose password already uses the new name just logs in', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    addWorld('w1');
    await addAccount('bob', { legacy_name: 'b_o_b' });
    assert.ok((await login('bob')).loggedIn());
    await settle();
    assert.equal(db.ops.getField('user', 'bob', 'legacy_name'), null);
});

test('a reset password works once it is used; the old one cancels it', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    addWorld('w1');
    const reset = async (ms = HOUR) =>
        db.ops.setFields('user', 'alice', {
            resetHash: await bcrypt.hash(sha1('alicetemp'), 4), resetExpires: Date.now() + ms
        });
    await addAccount('alice');
    await reset(-HOUR);
    assert.deepEqual((await login('alice', 'temp')).answers(), [['invalidlogin', 2]]);
    await reset();
    (await login('alice')).hangUp();
    await settle();
    assert.equal(db.ops.getField('user', 'alice', 'resetHash'), null);

    await reset();
    db.ops.setValue('loginToken', 'h1', 'alice');
    db.ops.setAdd('userLoginTokens', 'alice', 'h1');
    (await login('alice', 'temp')).hangUp();
    await settle();
    assert.ok(await matches(db.ops.getField('user', 'alice', 'hash'), sha1('alicetemp')));
    assert.equal(db.ops.getField('user', 'alice', 'resetHash'), null);
    assert.equal(db.ops.exists('loginToken', 'h1'), false); // remembered devices are out
    assert.deepEqual((await login('alice')).answers(), [['invalidlogin', 2]]);
});

async function tokenFor(c) {
    c.deliver([UM.CU_MAKE_LOGIN_TOKEN]);
    await until('a token', () => c.answers().some((a) => a[0] === 'logintoken'));
    return c.answers().find((a) => a[0] === 'logintoken')[1];
}

test('a remembered device logs in without the password, but may not change the account', async (t) => {
    const { db, addAccount, addWorld, connectClient, login } = setup(t);
    addWorld('w1');
    await addAccount('alice', { email: 'a@example.com' });
    let c = await login('alice');
    const token = await tokenFor(c);
    c.deliver([UM.CU_MAKE_LOGIN_TOKEN]); // one per connection
    await settle();
    assert.equal(c.answers().length, 1);
    c.hangUp();

    c = connectClient();
    c.deliver([UM.CU_LOGIN_TOKEN, 'alice', token]);
    await until('the login', () => c.loggedIn());
    c.deliver([UM.CU_CHANGE_PASSWORD, c.password('alice', 'new')]);
    c.deliver([UM.CU_UPDATE_EMAIL, 'b@example.com']);
    assert.deepEqual(c.answers(), [['passwordfail'], ['emailfail']]);
    assert.equal(db.ops.getField('user', 'alice', 'email'), 'a@example.com');
    c.hangUp();

    // somebody else's token, and none at all
    await addAccount('bob');
    for (const [name, tok] of [['bob', token], ['alice', 'f'.repeat(64)], ['ghost', token]]) {
        c = connectClient();
        c.deliver([UM.CU_LOGIN_TOKEN, name, tok]);
        await answered(c);
        assert.deepEqual(c.answers(), [['invalidtoken']]);
        // and it opens nothing for a password login after it
        c.deliver([UM.CU_LOGIN_USER, 'bob', c.password('bob', 'nope')]);
        await answered(c, 2);
        assert.deepEqual(c.answers()[1], ['invalidlogin', 2]);
    }
});

test('a token of a deleted account is no way into another one', async (t) => {
    const { db, addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1');
    await addAccount('bob');
    const token = 'a'.repeat(64);
    db.ops.setValue('loginToken', crypto.createHash('sha256').update(token).digest('hex'), 'deleted');
    const c = connectClient();
    c.deliver([UM.CU_LOGIN_TOKEN, 'deleted', token]);
    await answered(c);
    assert.deepEqual(c.answers(), [['invalidlogin', 2]]);
    c.deliver([UM.CU_LOGIN_USER, 'bob', c.password('bob', 'nope')]);
    await answered(c, 2);
    assert.deepEqual(c.answers()[1], ['invalidlogin', 1]);
    assert.equal(users.size, 0);
});

test('only one login runs at a time, and none once logged in', async (t) => {
    const { addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1');
    await addAccount('alice');
    await addAccount('bob');
    const c = connectClient();
    c.deliver([UM.CU_LOGIN_USER, 'alice', c.password('alice')]);
    c.deliver([UM.CU_LOGIN_USER, 'bob', c.password('bob', 'nope')]);
    c.deliver([UM.CU_CREATE_USER, 'carol', c.password('carol')]);
    await until('the login', () => c.loggedIn());
    c.deliver([UM.CU_LOGIN_USER, 'bob', c.password('bob')]);
    c.deliver([UM.CU_CREATE_GUEST, 'guestabcd1234', c.password('guestabcd1234')]);
    c.deliver([UM.CU_FORGOT_PASSWORD, 'bob', 'bob@example.com']);
    await settle();
    assert.deepEqual(c.answers(), []);
    assert.deepEqual([...users.keys()], ['alice']);
});

test('nothing but a login is answered before one', async (t) => {
    const { db, addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1');
    await addAccount('alice', { email: 'a@example.com' });
    const c = connectClient();
    c.deliver([UM.CU_UPDATE_EMAIL, 'b@example.com']);
    c.deliver([UM.CU_REMOVE_USER, 'alice', c.password('alice')]);
    c.deliver([UM.CU_CREATE_PLAYER, 0, 'Second']);
    c.deliver([UM.CU_MAKE_LOGIN_TOKEN]);
    await settle();
    assert.deepEqual(c.answers(), []);
    assert.ok(db.ops.exists('user', 'alice'));
});

test('the character list: in the order of the account, without missing ones', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    addWorld('w1');
    await addAccount('alice', { players: '["Zed","Gone","Hero"]', email: 'a@example.com' });
    db.ops.setFields('player', 'Zed', {
        name: 'Zed', exps: '{"base":900}', colors: '[1,2]', sprites: '{"armor":77,"weapon":3}'
    });
    const c = await login('alice');
    assert.deepEqual(c.sent.find((m) => m[0] === UM.UC_USER_INFO), [UM.UC_USER_INFO, 'a@example.com', 0, 1000]);
    const list = c.sent.find((m) => m[0] === UM.UC_PLAYER_SUM);
    assert.equal(list[1], 2);
    assert.deepEqual(list.slice(2, 9).map(String), ['0', 'Zed', '900', '1', '2', '77', '3']);
    assert.equal(list[10], 'Hero');
    c.hangUp();
    await addAccount('empty', { players: '[]' });
    assert.deepEqual((await login('empty')).sent.at(-1), [UM.UC_PLAYER_SUM, '0']);
});

test('a login is recorded: the address, the latest last, and the time', async (t) => {
    const { db, addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1');
    await addAccount('alice', { ipAddresses: '["10.1.1.1"]' });
    for (const ip of ['10.2.2.2', '10.1.1.1']) {
        const c = connectClient(ip);
        c.deliver([UM.CU_LOGIN_USER, 'alice', c.password('alice')]);
        await until('the login', () => c.loggedIn());
        c.hangUp();
    }
    await settle();
    assert.deepEqual(JSON.parse(db.ops.getField('user', 'alice', 'ipAddresses')), ['10.2.2.2', '10.1.1.1']);
    assert.ok(Number(db.ops.getField('user', 'alice', 'lastLoginTime')) > Date.now() - 60000);
});

test('a database error is answered, and the login can be tried again', async (t) => {
    const { db, addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1');
    await addAccount('alice');
    const c = connectClient();
    db.fail = (name) => name === 'batch';
    c.deliver([UM.CU_LOGIN_USER, 'alice', c.password('alice')]);
    await answered(c);
    assert.deepEqual([c.answers(), c.closing], [[['servererror']], undefined]);
    // the account is right but its character list can't be read
    db.fail = (name, args) => name === 'getField' && args[2] === 'players';
    c.deliver([UM.CU_LOGIN_USER, 'alice', c.password('alice')]);
    await answered(c, 2);
    assert.deepEqual([c.answers()[1], c.closing], [['servererror'], true]);
    c.hangUp();
    assert.equal(users.size, 0);
});

test('CU_REMOVE_USER needs the password, even after a remembered login', async (t) => {
    const { db, addAccount, addWorld, connectClient, login } = setup(t);
    const world = addWorld('w1');
    await addAccount('alice');
    let c = await login('alice');
    const token = await tokenFor(c);
    c.hangUp();
    c = connectClient();
    c.deliver([UM.CU_LOGIN_TOKEN, 'alice', token]);
    await until('the login', () => c.loggedIn());
    c.deliver([UM.CU_REMOVE_USER, 'alice', c.password('alice', 'nope')]);
    c.deliver([UM.CU_UPDATE_EMAIL, 'b@example.com']); // nothing else meanwhile
    await until('the answers', () => c.closing);
    assert.deepEqual(c.answers(), [['invalidlogin', 2], ['removed_user_fail']]);
    assert.ok(db.ops.exists('user', 'alice'));
    c.hangUp();

    c = await login('alice');
    c.deliver([UM.CU_REMOVE_USER, 'alice', c.password('alice')]);
    await until('the answer', () => c.closing);
    c.hangUp();
    await settle();
    assert.deepEqual(c.answers(), [['removed_user_ok']]);
    assert.deepEqual(world.sent.at(-1), [UM.UW_PLAYERS_DELETED, ['Hero']]);
    for (const [collection, id] of [['user', 'alice'], ['player', 'Hero'], ['userLoginTokens', 'alice']])
        assert.equal(db.ops.exists(collection, id), false, collection);
    assert.equal(db.ops.setHas('usernames', null, 'alice'), false);
    assert.equal(db.ops.setHas('playerNames', null, 'Hero'), false);
    c = connectClient();
    c.deliver([UM.CU_LOGIN_TOKEN, 'alice', token]);
    await answered(c);
    assert.deepEqual(c.answers(), [['invalidtoken']]);
});

test('an account in game is not deleted', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1');
    await addAccount('alice');
    const c = await login('alice');
    c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
    await until('the load', () => world.loads().length === 1);
    c.deliver([UM.CU_REMOVE_USER, 'alice', c.password('alice')]);
    assert.deepEqual([c.answers(), c.closing], [[['removed_user_fail']], undefined]);
    assert.ok(db.ops.exists('user', 'alice'));
});

test('a changed password works, and logs remembered devices out', async (t) => {
    const { db, addAccount, addWorld, connectClient, login } = setup(t);
    addWorld('w1');
    await addAccount('alice', { resetHash: 'x', resetExpires: 1 });
    let c = await login('alice');
    const token = await tokenFor(c);
    c.deliver([UM.CU_CHANGE_PASSWORD, c.password('alice', 'new')]);
    c.deliver([UM.CU_CHANGE_PASSWORD, c.password('alice', 'newer')]); // too soon
    await answered(c, 3);
    await settle();
    assert.deepEqual(c.answers().slice(1), [['passwordfail'], ['passwordChanged']]);
    assert.notEqual(await tokenFor(c), undefined); // this device may be remembered again
    c.hangUp();
    c = connectClient();
    c.deliver([UM.CU_LOGIN_TOKEN, 'alice', token]);
    await answered(c);
    assert.deepEqual(c.answers(), [['invalidtoken']]);
    assert.ok((await login('alice', 'new')).loggedIn());
    assert.equal(db.ops.getField('user', 'alice', 'resetHash'), null);
});

test('the e-mail address can be changed and removed', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    addWorld('w1');
    await addAccount('alice');
    const c = await login('alice');
    c.deliver([UM.CU_UPDATE_EMAIL, 'bad@address']);
    c.deliver([UM.CU_UPDATE_EMAIL, 'a@example.com']);
    await answered(c, 2);
    assert.equal(db.ops.getField('user', 'alice', 'email'), 'a@example.com');
    c.deliver([UM.CU_UPDATE_EMAIL, '']);
    await answered(c, 3);
    db.fail = () => true;
    c.deliver([UM.CU_UPDATE_EMAIL, 'b@example.com']);
    await answered(c, 4);
    assert.deepEqual(c.answers(), [['invalidemail'], ['emailupdated'], ['emailupdated'], ['emailfail']]);
    assert.equal(db.ops.getField('user', 'alice', 'email'), '');
});

test('five taken usernames close the connection', async (t) => {
    const { addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1');
    await addAccount('taken');
    const c = connectClient();
    for (let i = 1; i <= 5; i++) {
        c.deliver([UM.CU_CREATE_USER, 'Taken', c.password('taken')]);
        await answered(c, i);
    }
    assert.deepEqual(c.answers().map((a) => a[1]), [4, 3, 2, 1, 0]);
    assert.equal(c.closing, true);
});

test('a new account: what is stored, and that it is logged in', async (t) => {
    const { db, addWorld, connectClient, login } = setup(t);
    addWorld('w1');
    const c = connectClient('10.4.4.4');
    c.deliver([UM.CU_CREATE_USER, 'Newbie', c.password('newbie'), 'n@example.com']);
    await until('the account', () => c.loggedIn());
    assert.deepEqual(c.sent.slice(-2), [[UM.UC_USER_INFO, 'n@example.com', 0, 1000], [UM.UC_PLAYER_SUM, '0']]);
    assert.ok(users.has('newbie'));
    const { hash, lastLoginTime, ...stored } = db.ops.getRecord('user', 'newbie');
    assert.ok(await matches(hash, sha1('newbiepw')));
    assert.ok(Number(lastLoginTime) > 0);
    assert.deepEqual(stored, {
        username: 'newbie', salt: '', banTime: '0', banDuration: '', membership: '0', players: '[]',
        gems: '2000', appearances: '[]', ipAddresses: '["10.4.4.4"]', bank_gold: '0', bank: '[]',
        email: 'n@example.com', guest: '0'
    });
    c.hangUp();
    assert.ok((await login('newbie')).loggedIn());
    const bad = connectClient();
    bad.deliver([UM.CU_CREATE_USER, 'other', bad.password('other'), 'nonsense']);
    bad.deliver([UM.CU_CREATE_USER, 'o-t-h', bad.password('o-t-h')]);
    bad.deliver([UM.CU_CREATE_USER, 'other', 'A'.repeat(120)]);
    assert.deepEqual(bad.answers(), [['invalidemail'], ['invalidusername'], ['servererror']]);
});

test('an account that could not be stored leaves its name free', async (t) => {
    const { db, addWorld, connectClient } = setup(t);
    addWorld('w1');
    const c = connectClient();
    db.fail = (name, args) => name === 'batch' && args.some((call) => call[1] === 'user');
    c.deliver([UM.CU_CREATE_USER, 'newbie', c.password('newbie')]);
    await answered(c);
    await settle();
    assert.deepEqual(c.answers(), [['servererror']]);
    assert.equal(db.ops.setHas('usernames', null, 'newbie'), false);
    db.fail = () => false;
    c.deliver([UM.CU_CREATE_USER, 'newbie', c.password('newbie')]);
    await until('the account', () => c.loggedIn());
});

test('an account whose client left while it was made exists, but is not logged in', async (t) => {
    const { db, addWorld, connectClient, login } = setup(t);
    addWorld('w1');
    const c = connectClient();
    c.deliver([UM.CU_CREATE_USER, 'newbie', c.password('newbie')]);
    c.hangUp();
    await until('the account', () => db.ops.exists('user', 'newbie'));
    await settle();
    assert.equal(users.size, 0);
    assert.ok((await login('newbie')).loggedIn());
});

test('only the latest 20 addresses an account logged in from are kept', async (t) => {
    const { db, addAccount, addWorld, connectClient } = setup(t);
    addWorld('w1');
    const old = Array.from({ length: 30 }, (_, i) => '10.1.1.' + i);
    await addAccount('alice', { ipAddresses: JSON.stringify(old) });
    const saved = async (ip) => {
        const c = connectClient(ip);
        c.deliver([UM.CU_LOGIN_USER, 'alice', c.password('alice')]);
        await until('the login', () => c.loggedIn());
        c.hangUp();
        await settle();
        return JSON.parse(db.ops.getField('user', 'alice', 'ipAddresses'));
    };
    assert.deepEqual(await saved('10.1.1.29'), old.slice(-20)); // the latest already: the rest still goes
    assert.deepEqual(await saved('10.2.2.2'), [...old.slice(-19), '10.2.2.2']);
    assert.deepEqual(await saved('10.1.1.11'), [...old.slice(-18), '10.2.2.2', '10.1.1.11']); // one in use stays
});

test('SAVE ACCOUNT gives a guest its gems and its invite counts', async (t) => {
    const { db, addAccount, addWorld, connectClient, login } = setup(t);
    addWorld('w1');
    await addAccount('friend', { ipAddresses: '["10.3.3.3"]' });
    const host = await login('friend');
    host.deliver([UM.CU_SEND_INVITE, '']);
    await answered(host);
    const [code, invite, link, left, mailed] = host.answers()[0];
    assert.deepEqual([code, link.endsWith('invite=' + invite), left, mailed], ['invitesent', true, 4, 0]);

    const c = connectClient();
    c.deliver([UM.CU_CREATE_GUEST, 'guestabcd1234', c.password('guestabcd1234')]);
    await until('the guest', () => c.loggedIn());
    assert.equal(db.ops.getField('user', 'guestabcd1234', 'gems'), '0');
    c.deliver([UM.CU_SEND_INVITE, '']);
    c.deliver([UM.CU_UPGRADE_GUEST, 'Newbie', c.password('newbie'), 'n@example.com', invite]);
    await answered(c, 2);
    await settle();
    assert.deepEqual(c.answers(), [['inviteguest'], ['guestupgraded', 'newbie']]);
    assert.deepEqual([...users.keys()], ['friend', 'newbie']);
    const saved = db.ops.getRecord('user', 'newbie');
    assert.deepEqual([saved.gems, saved.guest, saved.email, saved.username, saved.invitedBy],
        ['2000', '0', 'n@example.com', 'newbie', 'friend']);
    assert.equal(db.ops.exists('user', 'guestabcd1234'), false);
    assert.equal(db.ops.setHas('usernames', null, 'guestabcd1234'), false);
    assert.equal(JSON.parse(db.ops.getField('user', 'friend', 'notices')).length, 1);
    assert.equal(db.ops.exists('invite', invite), false);
    c.hangUp();
    assert.ok((await login('newbie')).loggedIn());
});

test('an invite reward the database refuses to look up is tried again at the next save', async (t) => {
    const { db, addAccount } = setup(t);
    await addAccount('friend');
    await addAccount('newbie', { invitedBy: 'friend' });
    const gems = () => db.ops.getField('user', 'friend', 'gemsoffline');
    db.fail = (name) => name === 'takeField';
    rewardInviteIfDue('newbie', 50);
    await settle();
    assert.ok(!gems());
    db.fail = () => false;
    for (let i = 0; i < 2; i++) { // paid once
        rewardInviteIfDue('newbie', 50);
        await settle();
    }
    assert.equal(Number(gems()), withDefaults({}).invite_reward_gems);
});

test('invites stop at the hourly limit', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    addWorld('w1');
    await addAccount('friend');
    const c = await login('friend');
    for (let i = 1; i <= 6; i++) {
        c.deliver([UM.CU_SEND_INVITE, '']);
        await answered(c, i);
    }
    assert.deepEqual(c.answers().map((a) => a[0]), [...Array(5).fill('invitesent'), 'invitelimit']);
    assert.equal(c.answers()[5][1], 60);
});

test('a CrazyGames player: not linked, a new account, the same one again, linking', async (t) => {
    const { db, addAccount, addWorld, connectClient, login } = setup(t);
    addWorld('w1');
    setMainConfig(withDefaults({ version: 1, user_password: PASSWORD, crazygames_game_id: 'g1' }));
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    t.mock.method(globalThis, 'fetch', async () => ({
        ok: true, json: async () => ({ publicKey: publicKey.export({ type: 'spki', format: 'pem' }) })
    }));
    const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const token = (userId, gameId = 'g1') => {
        const body = part({ alg: 'RS256' }) + '.' + part({ userId, gameId, exp: Date.now() / 1000 + 600 });
        return body + '.' + crypto.sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url');
    };
    let c = connectClient();
    c.deliver([UM.CU_LOGIN_CRAZYGAMES, token('cg1', 'other'), 0]);
    await answered(c, 1);
    c.deliver([UM.CU_LOGIN_CRAZYGAMES, token('cg1'), 0]);
    await answered(c, 2);
    assert.deepEqual(c.answers(), [['cginvalid'], ['cgnotlinked']]);
    c.deliver([UM.CU_LOGIN_CRAZYGAMES, token('cg1'), 1]);
    await until('the account', () => c.loggedIn());
    const name = c.answers()[2][1];
    assert.equal(c.answers()[2][0], 'cgaccount');
    await settle();
    assert.equal(db.ops.getValue('crazyGamesUser', 'cg1'), name);
    assert.deepEqual([db.ops.getField('user', name, 'crazygames'), db.ops.getField('user', name, 'guest')], ['cg1', '1']);
    c.hangUp();

    c = connectClient();
    c.deliver([UM.CU_LOGIN_CRAZYGAMES, token('cg1'), 0]);
    await until('the login', () => c.loggedIn());
    assert.deepEqual(c.answers(), [['cgaccount', name]]);
    // saved under a name: the link follows
    c.deliver([UM.CU_UPGRADE_GUEST, 'named', c.password('named'), '']);
    await answered(c, 2);
    await settle();
    assert.equal(db.ops.getValue('crazyGamesUser', 'cg1'), 'named');
    // it has a password now, so deleting it takes that...
    c.deliver([UM.CU_REMOVE_USER, 'named', c.password('named', 'nope')]);
    await until('the answer', () => c.closing);
    assert.deepEqual(c.answers().slice(2), [['invalidlogin', 2], ['removed_user_fail']]);
    c.hangUp();
    // ...or a fresh CrazyGames sign-in
    c = connectClient();
    c.deliver([UM.CU_LOGIN_CRAZYGAMES, token('cg1'), 0]);
    await until('the login', () => c.loggedIn());
    c.deliver([UM.CU_REMOVE_USER, 'named', c.password('named', 'nope')]);
    await until('the answer', () => c.closing);
    await settle();
    assert.deepEqual(c.answers().at(-1), ['removed_user_ok']);
    assert.equal(db.ops.exists('crazyGamesUser', 'cg1'), false);
    c.hangUp();

    await addAccount('alice');
    c = await login('alice');
    c.deliver([UM.CU_LINK_CRAZYGAMES, token('cg2')]);
    await answered(c, 1);
    c.deliver([UM.CU_LINK_CRAZYGAMES, token('cg3')]);
    await answered(c, 2);
    assert.deepEqual(c.answers(), [['cglinked'], ['cglinkfail']]);
});

test('a second character of the same name is refused, and another can be made', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1');
    await addAccount('alice');
    const c = await login('alice');
    c.deliver([UM.CU_CREATE_PLAYER, 0, 'hero']);
    await answered(c);
    assert.deepEqual(c.answers(), [['playerexists']]);
    c.deliver([UM.CU_CREATE_PLAYER, 0, 'Second']);
    c.deliver([UM.CU_CREATE_PLAYER, 0, 'Third']); // one at a time
    c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
    await until('the load', () => world.loads().length === 1);
    await settle();
    assert.deepEqual(world.loads().map((m) => m[1]), ['Second']);
});

test('a load the database refuses can be tried again', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    const world = addWorld('w1');
    await addAccount('alice');
    const c = await login('alice');
    db.fail = (name, args) => name === 'getField' && args[2] === 'inventory';
    c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
    await answered(c);
    assert.deepEqual(c.answers(), [['servererror']]);
    db.fail = () => false;
    c.deliver([UM.CU_LOGIN_PLAYER, 0, 0]);
    await until('the load', () => world.loads().length === 1);
    // gold staged while away comes with the character
    const info = world.loads()[0][2][1];
    assert.equal(info.gold, 5);
});

test('a name that cannot be looked up is not taken for a free one', async (t) => {
    const { db, addAccount, addWorld, connectClient, login } = setup(t);
    const world = addWorld('w1');
    await addAccount('alice');
    db.fail = (name) => name === 'setMembers';
    const c = await connectClient();
    c.deliver([UM.CU_CREATE_USER, 'ALICE2', c.password('alice2')]);
    await answered(c);
    assert.deepEqual(c.answers(), [['servererror']]);
    db.fail = () => false;
    const d = await login('alice');
    db.fail = (name) => name === 'setMembers';
    d.deliver([UM.CU_CREATE_PLAYER, 0, 'hero']); // "Hero" exists
    await answered(d);
    assert.deepEqual(d.answers(), [['servererror']]);
    assert.equal(world.loads().length, 0);
    db.fail = () => false;
    d.deliver([UM.CU_CREATE_PLAYER, 0, 'Second']);
    await until('the load', () => world.loads().length === 1);
});

test('a password that could not be stored is not reported as changed', async (t) => {
    const { db, addAccount, addWorld, login } = setup(t);
    addWorld('w1');
    await addAccount('alice');
    const c = await login('alice');
    db.fail = (name) => name === 'setFields';
    c.deliver([UM.CU_CHANGE_PASSWORD, c.password('alice', 'new')]);
    await answered(c);
    assert.deepEqual(c.answers(), [['passwordfail']]);
});

test('an invite pays nothing for an account made on the inviter\'s own network', async (t) => {
    const { db, addAccount, addWorld, connectClient, login } = setup(t);
    addWorld('w1');
    await addAccount('friend', { ipAddresses: '["10.3.3.3","2001:db8:5:5::1"]' });
    const host = await login('friend');
    // [address, whether the inviter is to be paid]
    const from = [['10.3.3.3', false], ['2001:db8:5:5::7', false], ['2001:db8:5:6::1', true], ['10.3.3.4', true]];
    for (const [i, [ip, pays]] of from.entries()) {
        host.deliver([UM.CU_SEND_INVITE, '']);
        await answered(host, i + 1);
        const c = connectClient(ip);
        const name = 'newbie' + i;
        c.deliver([UM.CU_CREATE_USER, name, c.password(name), '', host.answers()[i][1]]);
        await until('the account', () => c.loggedIn());
        await settle();
        assert.equal(db.ops.getField('user', name, 'invitedBy'), pays ? 'friend' : null, ip);
        c.hangUp();
    }
});

test('a second password change right after the first is answered too', async (t) => {
    const { addAccount, addWorld, login } = setup(t);
    addWorld('w1');
    await addAccount('alice');
    const c = await login('alice');
    c.deliver([UM.CU_CHANGE_PASSWORD, c.password('alice', 'first1')]);
    c.deliver([UM.CU_CHANGE_PASSWORD, c.password('alice', 'second')]); // the first is still being saved
    await answered(c, 2);
    c.deliver([UM.CU_CHANGE_PASSWORD, c.password('alice', 'third1')]);
    await answered(c, 3);
    assert.deepEqual(c.answers(), [['passwordfail'], ['passwordChanged'], ['passwordfail']]);
    c.hangUp();
    assert.ok((await login('alice', 'first1')).loggedIn());
});

test('a name made for guests can not be registered', async (t) => {
    const { db, addWorld, connectClient } = setup(t);
    addWorld('w1');
    const c = connectClient();
    c.deliver([UM.CU_CREATE_USER, 'Guestabcd1234', c.password('guestabcd1234')]);
    await answered(c);
    assert.deepEqual(c.answers(), [['invalidusername']]);
    assert.equal(db.ops.exists('user', 'guestabcd1234'), false);
    c.deliver([UM.CU_CREATE_USER, 'guestbook', c.password('guestbook')]); // (this one is fine)
    await until('the account', () => c.loggedIn());
});
