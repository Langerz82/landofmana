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

// Logging out and back in heals nobody, and readies nothing (js/world/leftplayers.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import { Types } from '../../js/core/common.js';
import { REGEN_MS } from '../../js/core/constants.js';

const M = Types.Messages;
const BESERKER = 0; // index in shared/data/skills2.json: a buff, ready again after 30 seconds
// What waits to be sent to a player.
const queueOf = (p) => p.map.entities.broadcaster.packets.get(p.id);

function setup(t) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1760000000000 });
    const w = makeWorld(t);
    // (an account can't enter again within a second)
    const again = (name = 'Hero', parts) => {
        t.mock.timers.tick(1001);
        return w.join(name, parts);
    };
    return { ...w, p: w.join('Hero'), again };
}
const cast = (p) => {
    const before = p.effectHandler.skillEffects.length;
    p.packetHandler.skillActionHandler.handleSkill([BESERKER, 0, p.x, p.y]);
    return p.effectHandler.skillEffects.length > before;
};

test('a hurt player comes back hurt, less what they would have regained', (t) => {
    const { p, again } = setup(t);
    const max = p.stats.hpMax;
    p.stats.hp = 1;
    p.connection.drop();
    let back = again();
    assert.notEqual(back, p);
    assert.equal(back.stats.hp, 1);
    assert.equal(back.stats.hpMax, max);

    back.connection.drop();
    t.mock.timers.tick(REGEN_MS * 2);
    back = again();
    assert.equal(back.stats.hp, 1 + 2 * back.regenHp());

    back.connection.drop();
    t.mock.timers.tick(REGEN_MS * 10);
    assert.equal(again().stats.hp, max);
});

test('leaving before entering the map does not lose it', (t) => {
    const { p, again } = setup(t);
    p.stats.hp = 1;
    p.connection.drop();
    const back = again();
    back.packetHandler.inWorld = false;
    back.connection.drop();
    assert.equal(again().stats.hp, 1);
});

test('the client is told that their health is not all of it', (t) => {
    const { p, again } = setup(t);
    p.stats.hp = 1;
    p.connection.drop();
    const back = again();
    queueOf(back).length = 0;
    back.teleportPending = true;
    back.packetHandler.movementHandler._arriveOnMap(0, 0);
    const info = queueOf(back).find((m) => m[0] === M.WC_STATINFO);
    // (after the five stats: the first bar, health, and its maximum)
    assert.deepEqual(info.slice(6, 8), [1, back.stats.hpMax]);
});

test('the dead come back as if revived', (t) => {
    const { p, again } = setup(t);
    p.stats.hp = 0;
    p.isDead = true;
    p.connection.drop();
    const back = again();
    assert.equal(back.stats.hp, back.stats.hpMax);
});

test('skills and potions still have to recharge', (t) => {
    const { p, again } = setup(t);
    assert.equal(cast(p), true);
    const ready = Date.now() + 15000;
    p.items.consumeReadyAt = ready;
    p.connection.drop();
    t.mock.timers.tick(10000);
    let back = again();
    assert.equal(back.items.consumeReadyAt, ready);
    queueOf(back).length = 0;
    assert.equal(cast(back), false);
    assert.match(JSON.stringify(queueOf(back)), /Beserker is ready in 19s/);
    t.mock.timers.tick(20000);
    assert.equal(cast(back), true);
    // refused for having just been cast: their client shows that itself
    queueOf(back).length = 0;
    assert.equal(cast(back), false);
    assert.doesNotMatch(JSON.stringify(queueOf(back)), /is ready in/);
});

test('it is forgotten once it makes no difference, and is for that character only', (t) => {
    const { world, p, again } = setup(t);
    p.stats.hp = 1;
    p.connection.drop();
    assert.equal(world.left._left.size, 1);
    const other = again('Other');
    assert.equal(other.stats.hp, other.stats.hpMax);
    // the same name, on another account
    const namesake = { name: 'Hero', user: { name: 'hero2' }, stats: { hp: 50, hpMax: 50 }, skills: [], items: {} };
    world.left.restore(namesake);
    assert.equal(namesake.stats.hp, 50);

    other.stats.hp = 1;
    other.connection.drop();
    assert.equal(world.left._left.size, 1);
    t.mock.timers.tick(REGEN_MS * 10);
    const third = again('Third');
    third.connection.drop();
    assert.equal(world.left._left.size, 0);
});
