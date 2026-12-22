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

// Character loads and logins (user/userhandler.js, user/worldhandler.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../js/data/data.js';
import { Types } from '../../js/core/common.js';
import { hashes, players, recentEntries, setMainConfig } from '../../js/core/context.js';
import UserHandler from '../../js/user/userhandler.js';
import WorldHandler from '../../js/user/worldhandler.js';
import protocol from '../../js/net/protocol.js';
import { makeWorld } from '../helpers/gameworld.js';

const UM = Types.UserMessages;
const KEY = (c) => c.repeat(64);

function setup(t) {
    for (const level of ['log', 'info', 'warn', 'error']) t.mock.method(console, level, () => {});
    setMainConfig({ protocol: 'http', address: '127.0.0.1', port: 1342 });
    t.after(() => {
        hashes.clear();
        players.clear();
        recentEntries.clear();
    });
    const world = { players: [], maxPlayers: 100, ban: { isUserBanned: () => false } };
    const uh = new UserHandler({}, {}, world);
    const sent = [];
    uh.connection = { send: (m) => sent.push(m) };
    // The character itself isn't what's tested here.
    uh.handleLoadUserInfo = (name, info) => {
        uh.player = {
            name, hash: info[1], user: { name: info[0] }, world,
            setConnection() {},
            start() { this.started = true; }
        };
    };
    for (const part of ['PlayerInfo', 'PlayerQuests', 'PlayerAchievements', 'PlayerItems'])
        uh['handleLoad' + part] = () => {};
    const load = (username, name, key) =>
        uh.handleLoadPlayerData([name, [[username, key], {}, [], [], [], [], []]]);
    const login = (name, key, isClosed = false) => {
        const conn = { isClosed, got: [], listen() {}, onClose() {}, send(m) { this.got.push(m); }, disconnect() { this.gone = true; } };
        new WorldHandler(uh, conn).handleLoginPlayer([name, key]);
        return conn;
    };
    return { uh, world, sent, load, login };
}

test('a new load cancels the unused key of an earlier one', (t) => {
    const { load, login } = setup(t);
    load('alice', 'Hero', KEY('a'));
    load('bob', 'Bobby', KEY('c'));
    load('alice', 'Hero', KEY('b'));
    assert.deepEqual([...hashes.keys()], [KEY('c'), KEY('b')]);
    assert.ok(login('Hero', KEY('a')).gone);
    assert.equal(players.size, 0);
});

test('nothing is loaded for an account that is in game or only just entered', (t) => {
    const { load, sent } = setup(t);
    players.set('alice', {});
    load('alice', 'Hero', KEY('a'));
    players.clear();
    recentEntries.set('alice', Date.now());
    load('alice', 'Hero', KEY('a'));
    assert.equal(hashes.size, 0);
    assert.deepEqual(sent, []);
    recentEntries.clear();
    load('alice', 'Hero', KEY('a'));
    assert.equal(sent[0][0], UM.WU_PLAYER_LOADED);
});

test('a login unpacked after its client has gone is ignored', (t) => {
    const { load, login } = setup(t);
    load('alice', 'Hero', KEY('a'));
    login('Hero', KEY('a'), true);
    assert.equal(players.size, 0);
});

test('a full world refuses players but not admins', (t) => {
    const { world, load, login } = setup(t);
    world.maxPlayers = 1;
    players.set('bob', {});
    load('alice', 'Hero', KEY('a'));
    const conn = login('Hero', KEY('a'));
    assert.ok(conn.gone);
    assert.equal(conn.got[0][0], Types.Messages.WC_ERROR);
    assert.equal(players.has('alice'), false);
});

test('messages sent while the link is down go out when it is back', (t) => {
    const { uh, sent } = setup(t);
    uh.detach();
    uh.sendPlayerGold('Hero', 50);
    assert.deepEqual(sent, []);
    uh.closed = false;
    uh.sendOldPackets();
    assert.deepEqual(sent, [[UM.WU_ADD_PLAYER_GOLD, 'Hero', 50]]);
});

test('a connection that never logs in is closed, one that did is not', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { world, join } = makeWorld(t);
    const p = join('Hero');
    const idle = { id: 1, isClosed: false, listen() {}, disconnect() { this.gone = true; } };
    new WorldHandler(world.userHandler, idle);
    t.mock.timers.tick(protocol.LIMITS.loginKeyTtlMs - 1);
    assert.ok(!idle.gone);
    t.mock.timers.tick(1);
    assert.ok(idle.gone);
    assert.ok(!p.connection.gone);
});

test('players come back where they left, on whatever map, even if they died there', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { world, sent, join, load } = makeWorld(t, 2);
    for (const map of world.maps) {
        map.hasStartingPosition = () => true;
        map.getRandomStartingPosition = () => ({ x: 40, y: 40 });
    }
    const UW = Types.UserMessages;
    const M = Types.Messages;
    const other = world.maps[1];
    // Logs in with a saved position, and enters as the clients do.
    const enter = (name, map) => {
        const key = load(name, { info: { map } });
        const conn = {
            id: 70000 + players.size, isClosed: false, listen(fn) { this.receive = fn; },
            onClose(fn) { this.closed = fn; }, send() {}, sendUTF8(m) { this.packet = m.split(','); }, disconnect() {}
        };
        conn.worldHandler = new WorldHandler(world.userHandler, conn);
        conn.worldHandler.handleLoginPlayer([name, key]);
        const index = Number(conn.packet[5]);
        conn.receive([M.CW_TELEPORT_MAP, index, 0, -1, -1, -1]);
        conn.receive([M.CW_TELEPORT_MAP, index, 1, -1, -1, -1]);
        const p = players.get(name.toLowerCase());
        return { conn, p, at: [p.map.index, p.x, p.y] };
    };
    const saved = (name) => sent.filter((m) => m[0] === UW.WU_SAVE_PLAYER_DATA && m[1] === name).at(-1)[2][1].map;

    const { conn, p, at } = enter('Hero', { mapIndex: 1, x: 328, y: 344, orientation: 2 });
    assert.deepEqual(at, [1, 328, 344]);
    p.setPosition(360, 360);
    conn.isClosed = true;
    conn.closed();
    p.die(null); // while still in the world
    t.mock.timers.tick(10000);
    assert.ok(!players.has('hero'));
    const map = saved('Hero');
    assert.deepEqual([map.mapIndex, map.x, map.y], [other.baseIndex, 360, 360]);
    const again = enter('Hero', { ...map, mapIndex: 1 });
    assert.deepEqual(again.at, [1, 360, 360]);
    assert.equal(again.p.isDead, false);
    assert.equal(again.p.stats.hp, again.p.stats.hpMax);

    // no such place (any more): the start
    other.grid[10][10] = 1;
    const nowhere = [
        { mapIndex: 0, x: 0, y: 0, orientation: 0 }, { mapIndex: 77, x: 168, y: 168, orientation: 2 },
        { mapIndex: 1, x: 168, y: 168, orientation: 2 }, { mapIndex: 1, x: 99999, y: 168, orientation: 2 }, {}
    ];
    nowhere.forEach((m, i) => assert.deepEqual(enter('New' + i, m).at, [0, 40, 40]));
    assert.ok(join);
});
