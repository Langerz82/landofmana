// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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
// An item that passes from one player to another is saved with both of them, or a crash
// of the server would leave it with both (world/worldserver.js saveTogether()).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import { Types } from '../../js/core/common.js';

const M = Types.Messages;
const UM = Types.UserMessages;
const SWORD = 201;

function setup(t) {
    const w = makeWorld(t);
    const { map, sent, join } = w;
    const sword = { slot: 0, kind: SWORD, count: 1, durability: 900, durabilityMax: 900, experience: 0 };
    const giver = join('Giver', { inventory: [sword] }), taker = join('Taker');
    const drop = (p = giver) => {
        p.connection.receive([M.CW_ITEMSLOT, 2, 0, 0, 1]);
        return [...map.entities.items.values()].at(-1);
    };
    const loot = (p, item) => p.connection.receive([M.CW_LOOT, item.id, item.x, item.y]);
    sent.length = 0;
    const saves = () => sent.filter((m) => m[0] === UM.WU_SAVE_PLAYER_DATA);
    // Who has the sword in what the userserver has, if the server crashed now.
    const owners = () => {
        const last = new Map([['Giver', true], ['Taker', false]]);
        for (const m of saves()) last.set(m[1], JSON.stringify(m[2]).includes('"kind":' + SWORD));
        return [...last].filter(([, has]) => has).map(([name]) => name);
    };
    return { ...w, giver, taker, drop, loot, saves, owners };
}

test('both are saved when one picks up what the other dropped', (t) => {
    const { world, taker, drop, loot, saves, owners } = setup(t);
    loot(taker, drop());
    assert.equal(taker.items.inventory.hasItemCount(SWORD), 1);
    world.saveExchanges();
    assert.deepEqual(saves().map((m) => m[1]).sort(), ['Giver', 'Taker']);
    assert.deepEqual(owners(), ['Taker']);
    world.saveExchanges();
    assert.equal(saves().length, 2);
});

for (const who of ['taker', 'giver'])
    test('also when the ' + who + ' leaves at once', (t) => {
        const s = setup(t);
        s.loot(s.taker, s.drop());
        s[who].connection.drop();
        assert.deepEqual(s.owners(), ['Taker']);
    });

test('and for what a player drops when they die', (t) => {
    const { world, map, giver, taker, loot, owners } = setup(t);
    world.loot.getPlayerDrop(taker, giver);
    loot(taker, [...map.entities.items.values()].at(-1));
    world.saveExchanges();
    assert.deepEqual(owners(), ['Taker']);
});

test('nothing is saved for one who takes their own item back, or a monster\'s', (t) => {
    const { world, map, giver, taker, drop, loot, saves } = setup(t);
    loot(giver, drop());
    const item = drop();
    item.droppedBy = null;
    loot(taker, item);
    assert.equal(map.entities.items.size, 0);
    world.saveExchanges();
    assert.equal(saves().length, 0);
});

test('dropping and taking over and over is one save each', (t) => {
    const { world, giver, taker, drop, loot, saves } = setup(t);
    for (let i = 0; i < 10; i++) {
        loot(taker, drop(giver));
        loot(giver, drop(taker));
    }
    world.saveExchanges();
    assert.equal(saves().length, 2);
});
