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

// Who is near enough to hear of something (map/mapentityqueries.js
// getPlayerAround(), map/mapbroadcaster.js sendNeighbours()).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import ItemRoom from '../../js/items/itemroom.js';
import Player from '../../js/entity/player/player.js';

test('the players around are those found among everything around', (t) => {
    const { map, join } = makeWorld(t);
    let seed = 7;
    const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
    const place = () => [random(40) * 16 + 8, random(40) * 16 + 8];
    const players = Array.from({ length: 25 }, (_, i) => join('P' + String.fromCharCode(97 + i)));
    const items = Array.from({ length: 60 }, () => map.entities.createItem(new ItemRoom([34, 1, 0, 0]), ...place()));
    const ids = (list) => list.map((e) => e.id).sort();
    let found = 0;
    for (let round = 0; round < 40; round++) {
        for (const p of players) p.setPosition(...place());
        for (const from of [...players, ...items]) {
            const range = [1, 3, 8, 15, 64][random(5)];
            const expected = map.entities.getEntitiesAround(from, range).filter((e) => e instanceof Player);
            assert.deepEqual(ids(map.entities.getPlayerAround(from, range)), ids(expected));
            found += expected.length;
        }
    }
    assert.ok(found > 1000);
});

test('news goes once to each player near, and to the one it is about unless left out', (t) => {
    const { map, join } = makeWorld(t);
    const [near, about, far] = [join('Near'), join('About'), join('Far')];
    about.setPosition(168, 168);
    near.setPosition(200, 168);
    far.setPosition(600, 600);
    const queue = (p) => map.entities.broadcaster.packets.get(p.id);
    const message = { serialize: () => [1, ['news']] };
    const heard = (...args) => {
        for (const p of [near, about, far]) queue(p).length = 0;
        map.entities.sendNeighbours(about, message, ...args);
        return [near, about, far].map((p) => queue(p).length);
    };
    assert.deepEqual(heard(null, 5), [1, 1, 0]);
    assert.deepEqual(heard(about, 5), [1, 0, 0]);
    assert.deepEqual(heard(), [1, 1, 1]);
});
