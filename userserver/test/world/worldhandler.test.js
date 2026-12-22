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
import { Types } from '../../js/core/common.js';
import { DBLogic, setDatabase, setMainConfig, worldHandlers, removeWorldHandler } from '../../js/core/context.js';
import WorldHandler from '../../js/world/worldhandler.js';

const UM = Types.UserMessages;
const PASSWORD = 'x'.repeat(20);

// A WorldHandler on a stand-in connection. The stand-in database holds every
// character load until the test releases it.
function setup(t) {
    for (const level of ['info', 'warn', 'error']) t.mock.method(console, level, () => {});
    setMainConfig({ user_password: PASSWORD });
    const waiting = [];
    const later = (value) => (...args) => {
        const callback = args.pop();
        waiting.push((fail) => callback(args[0].name || args[0], fail ? null : structuredClone(value)));
    };
    const golds = [];
    setDatabase({
        loadPlayerUserInfo: later([100, '', 0]),
        loadPlayerInfo: later({ from: 'info' }),
        loadQuests: later(['quests']),
        loadAchievements: later(['achievements']),
        loadItems: (name, type, store, callback) => later([store])(name, callback),
        loadUserBank: later(['bank']),
        addPlayerGoldOffline: (...args) => golds.push(args)
    });
    const sent = [];
    const connection = { listen() {}, send: (m) => sent.push(m), disconnect: () => sent.push('disconnect') };
    const wh = new WorldHandler(connection);
    t.after(() => removeWorldHandler(wh));
    const makeUser = (name) => ({ name, got: [], connection: { send(m) { this.user.got.push(m); } } });
    const user = (name) => {
        const u = makeUser(name);
        u.connection.user = u;
        return u;
    };
    const release = (fail) => {
        while (waiting.length > 0) waiting.shift()(fail);
    };
    return { wh, sent, golds, user, release };
}

test('nothing is accepted before the password check', (t) => {
    const { wh, golds } = setup(t);
    wh.listener([UM.WU_ADD_PLAYER_GOLD, 'Alice', 5]);
    assert.deepEqual(golds, []);
    wh.game_server = true;
    wh.listener([UM.WU_ADD_PLAYER_GOLD, 'Alice', 5]);
    assert.deepEqual(golds, [['Alice', 5]]);
});

test('a wrong password is refused and never listed as a world', (t) => {
    const { wh, sent } = setup(t);
    wh.listener([UM.WU_GAMESERVER_INFO, 'World', 0, 100, '127.0.0.1', 1342, 'y'.repeat(20), 'key']);
    assert.deepEqual(sent, [[UM.UW_AUTH_FAILED, 'badpassword'], 'disconnect']);
    assert.ok(!worldHandlers.includes(wh));
});

test('two characters loading at once each keep their own data and key', (t) => {
    const { wh, sent, user, release } = setup(t);
    const a = user('alice');
    const b = user('bob');
    wh.sendPlayerToWorld(a, 'alice', 'AliceP');
    wh.sendPlayerToWorld(b, 'bob', 'BobP');
    release();
    assert.deepEqual(sent.map((m) => m[1]), ['AliceP', 'BobP']);
    const [name, key] = sent[0][2][0];
    assert.equal(name, 'alice');
    assert.equal(key, a.sessionHash);
    assert.notEqual(a.sessionHash, b.sessionHash);
    assert.deepEqual(sent[0][2].slice(1), [
        { from: 'info' }, ['quests'], ['achievements'], ['inventory'], ['bank'], ['equipment']
    ]);
    wh.handlePlayerLoaded(['BobP', 'http', 'host', 1]);
    assert.equal(a.got.length, 0);
    assert.equal(b.got[0][0], UM.UC_WORLD_READY);
});

test('a new character gets the account bank and starter items', (t) => {
    const { wh, sent, user, release } = setup(t);
    wh.createPlayerToWorld(user('alice'), 'alice', 'AliceP');
    release();
    const data = sent[0][2];
    assert.equal(data.length, 7);
    assert.equal(data[1].created, 1);
    assert.equal(data[4][0].count, 10);
    assert.deepEqual(data[5], ['bank']);
});

test('a database error abandons the load and tells the player', (t) => {
    const { wh, sent, user, release } = setup(t);
    const a = user('alice');
    wh.sendPlayerToWorld(a, 'alice', 'AliceP');
    release(true);
    assert.deepEqual(sent, []);
    assert.deepEqual(a.got, [[UM.UC_ERROR, 'servererror']]);
    assert.equal(wh.pendingLogins.size, 0);
});

test('a player who disconnects mid-load leaves nothing behind', (t) => {
    const { wh, sent, user, release } = setup(t);
    wh.sendPlayerToWorld(user('alice'), 'alice', 'AliceP');
    wh.abandonPendingLogin('AliceP');
    release();
    assert.deepEqual(sent, []);
    assert.deepEqual([wh.playerLoadData, wh.playerSaveData], [{}, {}]);
});

test('a shutdown waits for every save being written, and only for those', (t) => {
    const { wh, sent, user, release } = setup(t);
    const writing = [];
    DBLogic.savePlayer = (username, name, data, callback) => writing.push(callback);
    DBLogic.createPlayerNameInUser = () => {};
    const save = (name) => wh.handleSavePlayerData([name, [[name.toLowerCase(), null], {}, [], [], [], [], []], 0]);

    // loaded, but its client never enters the world
    wh.sendPlayerToWorld(user('alice'), 'alice', 'AliceP');
    release();
    wh.handlePlayerLoaded(['AliceP', 'http', 'host', 1]);

    sent.length = 0;
    wh.sendWorldSave(true);
    assert.deepEqual(sent, [[UM.UW_WORLD_SAVE, 1]]);
    wh.handleSavePlayersList([['Bob', 'Carol']]);
    save('Bob');
    writing.shift()(null); // written before the next one arrives
    save('Carol');
    wh.handleWorldSaveDone();
    assert.equal(wh.isWorldSaved(), false);
    writing.shift()(null);
    assert.equal(wh.isWorldSaved(), true);
});
