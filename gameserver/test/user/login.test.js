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

// Character loads and logins (user/userserverlink.js, user/playerconnection.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Types } from '../../js/core/common.js';
import { hashes, recentEntries } from '../../js/core/context.js';
import PlayerConnection from '../../js/user/playerconnection.js';
import protocol from '../../js/net/protocol.js';
import { makeWorld } from '../helpers/gameworld.js';

const UM = Types.UserMessages;
const KEY = (c) => c.repeat(64);

function setup(t) {
    const { world, sent, load: loadWith } = makeWorld(t);
    world.guilds.loaded = false; // (its messages aren't what's tested here)
    const uh = world.userServer;
    const load = (username, name, key) => loadWith(name, { username, key });
    const login = (name, key, isClosed = false) => {
        const conn = { isClosed, got: [], listen() {}, onClose() {}, send(m) { this.got.push(m); }, disconnect() { this.gone = true; } };
        new PlayerConnection(uh, conn).handleLoginPlayer([name, key]);
        return conn;
    };
    return { uh, world, sent, load, login };
}

test('a new load cancels the unused key of an earlier one', (t) => {
    const { world, load, login } = setup(t);
    load('alice', 'Hero', KEY('a'));
    load('bob', 'Bobby', KEY('c'));
    load('alice', 'Hero', KEY('b'));
    assert.deepEqual([...hashes.keys()], [KEY('c'), KEY('b')]);
    assert.ok(login('Hero', KEY('a')).gone);
    assert.equal(world.players.size, 0);
});

test('nothing is loaded for an account that is in game or only just entered', (t) => {
    const { world, load, sent } = setup(t);
    const alice = { name: 'Hero', user: { name: 'alice' } };
    world.players.add(alice);
    load('alice', 'Hero', KEY('a'));
    world.players.remove(alice);
    recentEntries.set('alice', Date.now());
    load('alice', 'Hero', KEY('a'));
    assert.equal(hashes.size, 0);
    assert.deepEqual(sent, []);
    recentEntries.clear();
    load('alice', 'Hero', KEY('a'));
    assert.equal(sent[0][0], UM.WU_PLAYER_LOADED);
});

test('a login unpacked after its client has gone is ignored', (t) => {
    const { world, load, login } = setup(t);
    load('alice', 'Hero', KEY('a'));
    login('Hero', KEY('a'), true);
    assert.equal(world.players.size, 0);
});

test('a full world refuses players but not admins', (t) => {
    const { world, load, login } = setup(t);
    world.maxPlayers = 1;
    world.players.add({ name: 'Bobby', user: { name: 'bob' } });
    load('alice', 'Hero', KEY('a'));
    const conn = login('Hero', KEY('a'));
    assert.ok(conn.gone);
    assert.equal(conn.got[0][0], Types.Messages.WC_ERROR);
    assert.equal(world.players.hasUsername('alice'), false);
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
    new PlayerConnection(world.userServer, idle);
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
            id: 70000 + world.players.size, isClosed: false, listen(fn) { this.receive = fn; },
            onClose(fn) { this.closed = fn; }, send() {}, sendUTF8(m) { this.packet = m.split(','); }, disconnect() {}
        };
        conn.playerConnection = new PlayerConnection(world.userServer, conn);
        conn.playerConnection.handleLoginPlayer([name, key]);
        const index = Number(conn.packet[5]);
        conn.receive([M.CW_TELEPORT_MAP, index, 0, -1, -1, -1]);
        conn.receive([M.CW_TELEPORT_MAP, index, 1, -1, -1, -1]);
        const p = world.players.getByUsername(name.toLowerCase());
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
    assert.ok(!world.players.hasUsername('hero'));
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

test('what is sent at login reaches the player on the map they enter, once', (t) => {
    const { world, join } = makeWorld(t, 2);
    const p = join('Hero');
    p.mapStatus = 0; // still loading the map they logged in to
    const daily = () => p.connection.got.flat().filter((m) => m[0] === Types.Messages.WC_DAILY_TASKS);
    const tick = () => world.maps.forEach((map) => map.entities.processPackets());
    tick();
    assert.equal(daily().length, 0);
    p.packetHandler.movementHandler._moveToMap(world.maps[1], { x: 168, y: 168 });
    tick();
    assert.equal(daily().length, 0);
    p.packetHandler.movementHandler._arriveOnMap(1, -1);
    tick();
    tick();
    assert.equal(daily().length, 1);
    assert.equal(daily()[0][2].length, p.daily.tasks.length);
});

test('a client that sends packets without logging in is disconnected', (t) => {
    const { world } = makeWorld(t);
    let closed = 0;
    const conn = {
        id: 7, isClosed: false, send() {}, close() {},
        listen(f) { this.receive = f; },
        disconnect() { closed++; }
    };
    new PlayerConnection(world.userServer, conn);
    for (let i = 0; i < 250; i++) conn.receive([Types.Messages.BI_SYNCTIME, 1]);
    assert.equal(closed, 0);
    for (let i = 0; i < 50; i++) conn.receive([Types.Messages.BI_SYNCTIME, 1]);
    assert.equal(closed, 1);
});
