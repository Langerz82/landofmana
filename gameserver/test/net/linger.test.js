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
import { players, setMainConfig } from '../../js/core/context.js';
import { Types } from '../../js/core/common.js';
import { lingerMs, pingTimes } from '../../js/net/linger.js';

const M = Types.Messages;
const UM = Types.UserMessages;

function setup(t, config) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1760000000000 });
    const w = makeWorld(t);
    if (config) setMainConfig(config);
    const p = w.join('Hero');
    w.sent.length = 0;
    return {
        ...w,
        p,
        inWorld: () => w.map.entities.players.has(p.id) && players.has('hero'),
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
    setMainConfig({ disconnect_linger_seconds: 0 });
    const q = three.join('Other');
    q.connection.lose();
    assert.ok(!players.has('other'));
    for (const bad of [undefined, null, -1, 'x', NaN])
        assert.equal(lingerMs({ disconnect_linger_seconds: bad }), 10000);
});

test('time spent silent counts, but only if the player really was silent', (t) => {
    const { p, inWorld, join } = setup(t);
    const cheat = join('Cheat');
    t.mock.timers.tick(4000);
    cheat.connection.receive([M.CW_REQUEST, 3]); // plays on without answering pings
    t.mock.timers.tick(5000);
    p.connection.lose('ping timeout');
    cheat.connection.lose('ping timeout');
    t.mock.timers.tick(1000);
    assert.equal(inWorld(), false);
    assert.ok(players.has('cheat'));
    t.mock.timers.tick(4000);
    assert.ok(!players.has('cheat'));
});

test('a kicked player is gone at once, also while waiting', (t) => {
    const { world, inWorld, p, join } = setup(t);
    p.connection.disconnect = () => p.connection.lose('server namespace disconnect');
    p.packetHandler.timeout();
    assert.equal(inWorld(), false);
    const q = join('Other');
    q.connection.lose();
    assert.ok(players.has('other'));
    world.userHandler.handleKickUser('other');
    assert.ok(!players.has('other'));
});

test('a silent connection is noticed within the time, but not after a hiccup', () => {
    const at = (s) => pingTimes({ disconnect_linger_seconds: s });
    assert.deepEqual(at(10), { pingInterval: 3000, pingTimeout: 7000 });
    assert.deepEqual(at(0), at(10));
    assert.deepEqual(at(600), { pingInterval: 25000, pingTimeout: 20000 }); // socket.io's own
});
