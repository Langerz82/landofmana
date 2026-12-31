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
import { withDefaults } from '../../js/app/config.js';
import WorldHandler from '../../js/world/worldhandler.js';

const UM = Types.UserMessages;
const PASSWORD = 'x'.repeat(20);
const settle = () => new Promise((r) => setImmediate(r));

// A WorldHandler on a stand-in connection. The stand-in database holds every
// character load until the test releases it.
function setup(t) {
    for (const level of ['info', 'warn', 'error']) t.mock.method(console, level, () => {});
    setMainConfig(withDefaults({ user_password: PASSWORD }));
    const waiting = [];
    const later = (value) => () =>
        new Promise((resolve, reject) => {
            waiting.push((fail) => (fail ? reject(new Error('no database')) : resolve(structuredClone(value))));
        });
    const golds = [];
    setDatabase({
        loadPlayerUserInfo: later([100, '', 0]),
        loadPlayerInfo: later({ from: 'info' }),
        loadQuests: later(['quests']),
        loadAchievements: later(['achievements']),
        loadItems: (name, field) => later([field])(),
        loadUserBank: later(['bank']),
        loadBankGold: later(75),
        addPlayerGoldOffline: async (...args) => void golds.push(args)
    });
    const sent = [];
    const connection = { listen() {}, send: (m) => sent.push(m), disconnect: () => sent.push('disconnect') };
    const wh = new WorldHandler(connection);
    t.after(() => removeWorldHandler(wh));
    const makeUser = (name) => ({ name, got: [], backToChoosing() {}, connection: { send(m) { this.user.got.push(m); } } });
    const user = (name) => {
        const u = makeUser(name);
        u.connection.user = u;
        return u;
    };
    const release = async (fail) => {
        while (waiting.length > 0) {
            waiting.shift()(fail);
            await settle();
        }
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

test('two characters loading at once each keep their own data and key', async (t) => {
    const { wh, sent, user, release } = setup(t);
    const a = user('alice');
    const b = user('bob');
    wh.sendPlayerToWorld(a, 'alice', 'AliceP');
    wh.sendPlayerToWorld(b, 'bob', 'BobP');
    await release();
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

test('a new character gets the account bank and starter items', async (t) => {
    const { wh, sent, user, release } = setup(t);
    wh.createPlayerToWorld(user('alice'), 'alice', 'AliceP');
    await release();
    const data = sent[0][2];
    assert.equal(data.length, 7);
    assert.deepEqual([data[1].created, data[1].bankGold], [1, 75]);
    assert.equal(data[4][0].count, 10);
    assert.deepEqual(data[5], ['bank']);
});

test('a database error abandons the load and tells the player', async (t) => {
    const { wh, sent, user, release } = setup(t);
    const a = user('alice');
    wh.sendPlayerToWorld(a, 'alice', 'AliceP');
    await release(true);
    assert.deepEqual(sent, []);
    assert.deepEqual(a.got, [[UM.UC_ERROR, 'servererror']]);
    assert.equal(wh.pendingLogins.size, 0);
});

test('a player who disconnects mid-load leaves nothing behind', async (t) => {
    const { wh, sent, user, release } = setup(t);
    wh.sendPlayerToWorld(user('alice'), 'alice', 'AliceP');
    wh.abandonPendingLogin('AliceP');
    await release();
    assert.deepEqual(sent, []);
    assert.deepEqual([wh.pendingLogins.size, wh.savingPlayers.size], [0, 0]);
});

test('a shutdown waits for every save being written, and only for those', async (t) => {
    const { wh, sent, user, release } = setup(t);
    const writing = [];
    DBLogic.savePlayer = () => new Promise((resolve) => writing.push(resolve));
    DBLogic.createPlayerNameInUser = async () => {};
    const save = (name) => wh.handleSavePlayerData([name, [[name.toLowerCase(), null], {}, [], [], [], [], []], 0]);

    // loaded, but its client never enters the world
    wh.sendPlayerToWorld(user('alice'), 'alice', 'AliceP');
    await release();
    wh.handlePlayerLoaded(['AliceP', 'http', 'host', 1]);

    sent.length = 0;
    wh.sendWorldSave(true);
    assert.deepEqual(sent, [[UM.UW_WORLD_SAVE, 1]]);
    wh.handleSavePlayersList([['Bob', 'Carol']]);
    save('Bob');
    writing.shift()(); // written before the next one arrives
    await settle();
    save('Carol');
    wh.handleWorldSaveDone();
    assert.equal(wh.isWorldSaved(), false);
    writing.shift()();
    await settle();
    assert.equal(wh.isWorldSaved(), true);
});

test('a save still being written when the next one starts is waited for', async (t) => {
    const { wh } = setup(t);
    wh.world = { key: 'w1' };
    const writing = [];
    DBLogic.saveAuctions = () => new Promise((resolve) => writing.push(resolve));
    wh.handleSavePlayerAuctions([]); // an autosave, slow to write
    wh.sendWorldSave(true);
    wh.handleSavePlayerAuctions([]); // the last one
    wh.handleWorldSaveDone();
    writing[0]();
    await settle();
    assert.equal(wh.isWorldSaved(), false); // the last one is still on its way
    writing[1]();
    await settle();
    assert.equal(wh.isWorldSaved(), true);
});

test('a new gameserver hears of the look prices also when none are saved', async (t) => {
    const { wh, sent } = setup(t);
    let prices = null;
    setDatabase({
        loadAuctions: async () => [], loadBans: async () => [], loadGuilds: async () => '',
        loadLooks: async () => prices
    });
    wh.world = { key: 'k' };
    const looks = async () => {
        sent.length = 0;
        wh.sendWorldData();
        await settle();
        return sent.filter((m) => m[0] === UM.UW_LOAD_PLAYER_LOOKS);
    };
    assert.deepEqual(await looks(), [[UM.UW_LOAD_PLAYER_LOOKS]]);
    prices = [0, 500];
    assert.deepEqual(await looks(), [[UM.UW_LOAD_PLAYER_LOOKS, 0, 500]]);
});
