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
import OnlinePlayers from '../../js/world/onlineplayers.js';
import { Types } from '../../js/core/common.js';
import { makeWorld } from '../helpers/gameworld.js';

const player = (username, name) => ({ name, user: { name: username } });

test('a player is found by account and by name, in any case', () => {
    const players = new OnlinePlayers();
    const p = player('alice', 'Hero');
    players.add(p);
    players.add(p);
    assert.equal(players.size, 1);
    assert.ok(players.hasUsername('alice') && !players.hasUsername('Hero'));
    assert.equal(players.getByUsername('alice'), p);
    assert.equal(players.getByName('hERO'), p);
    for (const name of ['alice', '__proto__', 'constructor', '', null, undefined, {}])
        assert.equal(players.getByName(name), undefined);
});

test('players are listed in the order they came', () => {
    const players = new OnlinePlayers();
    const [a, b, c] = ['a', 'b', 'c'].map((n) => player(n, n.toUpperCase()));
    [a, b, c].forEach((p) => players.add(p));
    players.remove(a);
    players.add(a);
    assert.deepEqual([...players], [b, c, a]);
});

test('removing a player leaves another with the same account or name', () => {
    const players = new OnlinePlayers();
    const [old, now] = [player('alice', 'Hero'), player('alice', 'Hero')];
    players.add(old);
    players.add(now);
    players.remove(old);
    assert.equal(players.getByUsername('alice'), now);
    assert.equal(players.getByName('hero'), now);
    players.remove(now);
    assert.equal(players.size, 0);
    assert.equal(players.getByName('hero'), undefined);
});

test('the userserver is told the number of players as they come and go', (t) => {
    const { world, sent, join } = makeWorld(t);
    const counts = () => sent.filter((m) => m[0] === Types.UserMessages.WU_UPDATE_PLAYER_COUNT).map((m) => m[1]);
    const [a, b] = [join('Aa'), join('Bb')];
    a.connection.drop();
    assert.deepEqual([world.getPlayerByName('aa'), world.getPlayerByName('bb')], [undefined, b]);
    b.connection.drop();
    assert.deepEqual(counts(), [1, 2, 1, 0]);
});
