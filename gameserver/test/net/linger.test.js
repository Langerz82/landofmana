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

// A player whose connection is lost stays in the world for a while
// (net/linger.js, packets/packethandler.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import { withDefaults } from '../../js/app/config.js';
import { hashes, setMainConfig } from '../../js/core/context.js';
import PlayerConnection from '../../js/user/playerconnection.js';
import { Types } from '../../js/core/common.js';
import { lingerMs, pingTimes } from '../../js/net/linger.js';

const M = Types.Messages;
const UM = Types.UserMessages;

function setup(t, config) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1760000000000 });
    const w = makeWorld(t);
    if (config) setMainConfig(withDefaults(config));
    const p = w.join('Hero');
    w.sent.length = 0;
    return {
        ...w,
        p,
        inWorld: () => w.map.entities.players.has(p.id) && w.world.players.hasUsername('hero'),
        saves: () => w.sent.filter((m) => m[0] === UM.WU_SAVE_PLAYER_DATA).length,
        logouts: () => w.sent.filter((m) => m[0] === UM.WU_PLAYER_LOGGED_IN && m[1] === 0).length
    };
}

test('a lost player stays 10 seconds, then is saved and removed once', (t) => {
    const { p, inWorld, saves, logouts } = setup(t);
    p.startKeyMove(4);
    p.connection.lose();
    assert.equal(p.keyMove, false); // not walking on by themselves
    t.mock.timers.tick(9999);
    assert.deepEqual([inWorld(), saves(), logouts()], [true, 0, 0]);
    t.mock.timers.tick(1);
    assert.deepEqual([inWorld(), saves(), logouts()], [false, 1, 1]);
    p.packetHandler.exitWorld();
    assert.equal(saves(), 1);
});

test('the time is configurable, and 0 removes them straight away', (t) => {
    const three = setup(t, { disconnect_linger_seconds: 3 });
    three.p.connection.lose();
    t.mock.timers.tick(2999);
    assert.equal(three.inWorld(), true);
    t.mock.timers.tick(1);
    assert.equal(three.inWorld(), false);
    setMainConfig(withDefaults({ disconnect_linger_seconds: 0 }));
    const q = three.join('Other');
    q.connection.lose();
    assert.ok(!three.world.players.hasUsername('other'));
    for (const bad of [undefined, null, -1, 'x', NaN])
        assert.equal(lingerMs(withDefaults({ disconnect_linger_seconds: bad })), 10000);
});

test('time spent silent counts, but only if the player really was silent', (t) => {
    const { world, p, inWorld, join } = setup(t);
    const cheat = join('Cheat');
    t.mock.timers.tick(4000);
    cheat.connection.receive([M.CW_REQUEST, 3]); // plays on without answering pings
    t.mock.timers.tick(5000);
    p.connection.lose('ping timeout');
    cheat.connection.lose('ping timeout');
    t.mock.timers.tick(1000);
    assert.equal(inWorld(), false);
    assert.ok(world.players.hasUsername('cheat'));
    t.mock.timers.tick(4000);
    assert.ok(!world.players.hasUsername('cheat'));
});

test('a kicked player is gone at once, also while waiting', (t) => {
    const { world, inWorld, p, join } = setup(t);
    p.connection.disconnect = () => p.connection.lose('server namespace disconnect');
    p.packetHandler.timeout();
    assert.equal(inWorld(), false);
    const q = join('Other');
    q.connection.lose();
    assert.ok(world.players.hasUsername('other'));
    world.userServer.handleKickUser('other');
    assert.ok(!world.players.hasUsername('other'));
});

test('a silent connection is noticed within the time, but not after a hiccup', () => {
    const at = (s) => pingTimes({ disconnect_linger_seconds: s });
    assert.deepEqual(at(10), { pingInterval: 3000, pingTimeout: 7000 });
    assert.deepEqual(at(0), at(10));
    assert.deepEqual(at(600), { pingInterval: 25000, pingTimeout: 20000 }); // socket.io's own
});

// Logging back in while still in the world.
const KEY = 'k'.repeat(64);
function rejoin(w, p, id = 60001, key = KEY) {
    const conn = {
        id, isClosed: false, got: [], packets: [],
        listen(fn) { this.receive = fn; },
        onClose(fn) { this.closed = fn; },
        send(m) { this.got.push(m); },
        sendUTF8(m) { this.packets.push(m.split(',')); },
        disconnect() { this.gone = true; },
        lose() { this.isClosed = true; this.closed(); }
    };
    conn.playerConnection = new PlayerConnection(w.world.userServer, conn);
    w.world.userServer.handlePlayerRejoin([p.user.name, p.name, key]);
    conn.playerConnection.handleLoginPlayer([p.name, key]);
    return conn;
}
const enter = (conn, map) => {
    conn.receive([M.CW_TELEPORT_MAP, map.index, 0, -1, -1, -1]);
    conn.receive([M.CW_TELEPORT_MAP, map.index, 1, -1, -1, -1]);
};

test('a player who logs back in in time carries on where they were', (t) => {
    const w = setup(t);
    const { world, map, p, sent, inWorld, saves, logouts, join } = w;
    // (their map has a start like any other)
    map.hasStartingPosition = () => true;
    map.getRandomStartingPosition = () => ({ x: 40, y: 40 });
    const friend = join('Friend');
    friend.attackers.set(p.id, p);
    p.setPosition(328, 344);
    p.stats.hp = 77;
    p.items.gold[0] = 1234;
    sent.length = 0;
    p.connection.lose();
    assert.deepEqual(sent, [[UM.WU_PLAYER_LOST, 'hero', 'Hero']]);
    t.mock.timers.tick(9000);
    world.userServer.connection.isUp = true;
    const oldId = p.id;
    const conn = rejoin(w, p);
    assert.deepEqual(sent.map((m) => m[0]), [UM.WU_PLAYER_LOST, UM.WU_PLAYER_LOADED, UM.WU_PLAYER_LOGGED_IN]);
    assert.deepEqual([sent.at(-1)[1], p.id], [1, 60001]);
    assert.ok(!map.entities.players.has(oldId) && map.entities.players.get(p.id) === p);
    assert.deepEqual([...friend.attackers.keys()], [p.id]);
    const packet = conn.packets[0];
    assert.deepEqual([packet[3], packet[4], packet[5], packet[6], packet[7]], ['60001', 'Hero', '0', '328', '344']);
    enter(conn, map);
    assert.deepEqual([p.x, p.y, p.stats.hp, p.items.gold[0]], [328, 344, 77, 1234]);
    const stats = map.entities.broadcaster.packets.get(p.id).find((m) => m[0] === M.WC_STATINFO);
    assert.deepEqual([stats[7], stats[8]], [77, p.stats.hpMax]);
    // for good: the old wait is over, and the next town warp is an ordinary one
    t.mock.timers.tick(10 * 60 * 1000);
    assert.deepEqual([inWorld(), saves(), logouts()], [true, 0, 0]);
    enter(conn, map);
    assert.deepEqual([p.x, p.y], [40, 40]);
    // and losing the connection again works the same
    conn.lose();
    t.mock.timers.tick(10000);
    assert.deepEqual([inWorld(), saves(), logouts()], [false, 1, 1]);
});

test('logging in holds the player there for a minute at most', (t) => {
    const { world, p, inWorld } = setup(t);
    p.connection.lose();
    t.mock.timers.tick(9000);
    p.packetHandler.holdForRejoin();
    t.mock.timers.tick(59000);
    assert.equal(inWorld(), true);
    p.packetHandler.holdForRejoin(); // again: no longer than 10 + 60 seconds in all
    t.mock.timers.tick(2000);
    assert.equal(inWorld(), false);
    assert.ok(world);
});

test('too late, or not their character: no way back in', (t) => {
    const w = setup(t);
    const { world, p, sent, inWorld } = w;
    const uh = world.userServer;
    const answer = () => sent.at(-1)[0];
    uh.handlePlayerRejoin(['hero', 'Hero', KEY]); // still connected
    assert.equal(answer(), UM.WU_REJOIN_FAILED);
    p.connection.lose();
    uh.handlePlayerRejoin(['hero', 'Another', KEY]);
    assert.equal(answer(), UM.WU_REJOIN_FAILED);
    uh.handlePlayerRejoin(['hero', 'Hero', KEY]);
    assert.equal(answer(), UM.WU_PLAYER_LOADED);
    t.mock.timers.tick(10 * 60 * 1000); // key never used
    assert.equal(inWorld(), false);
    assert.equal(hashes.size, 0);
    uh.handlePlayerRejoin(['hero', 'Hero', KEY]);
    assert.equal(answer(), UM.WU_REJOIN_FAILED);
});

test('killed or stunned meanwhile, they can still come back', (t) => {
    const w = setup(t);
    const { map, p } = w;
    p.setPosition(328, 344);
    p.connection.lose();
    p.die(null);
    let conn = rejoin(w, p);
    assert.equal(p.isDead, false);
    enter(conn, map);
    assert.deepEqual([p.x, p.y, p.mapStatus], [328, 344, 2]);
    conn.lose();
    p.freeze = true;
    conn = rejoin(w, p, 60002, 'q'.repeat(64));
    p.freeze = true;
    enter(conn, map);
    assert.deepEqual([p.x, p.y, p.mapStatus], [328, 344, 2]);
});
