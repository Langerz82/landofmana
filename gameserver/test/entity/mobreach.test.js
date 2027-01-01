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
// What a bow can hit, and a mob can reach: nothing through a wall. A mob with no way to
// reach its target goes home (entity/mob/mobai.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import { Types } from '../../js/core/common.js';
import { mobState } from '../../js/core/constants.js';

const M = Types.Messages;
const at = (tile) => tile * 16 + 8;

function setup(t) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1760000000000 });
    const w = makeWorld(t);
    const { world, map } = w;
    const hits = [];
    const handleDamage = world.handleDamage;
    world.handleDamage = function (entity, attacker, damage, crit) {
        hits.push([attacker, entity]);
        handleDamage.call(this, entity, attacker, damage, crit);
    };
    const join = (name, x = 10, y = 10) => {
        const p = w.join(name);
        p.stats.hp = p.stats.hpMax = 100000;
        p.setPosition(at(x), at(y));
        return p;
    };
    const archer = join('Archer');
    archer.setAttackRange(10);
    const addMob = (x, y) => {
        const mob = map.entities.addMob(1, at(x), at(y), null);
        mob.stats.hp = mob.stats.hpMax = 100000;
        return mob;
    };
    const wall = (x, gap) => {
        for (let y = 0; y < map.height; y++) map.grid[y][x] = y === gap ? 0 : 1;
    };
    // Whether the archer hits it.
    const shoot = (target) => {
        t.mock.timers.tick(1000);
        hits.length = 0;
        archer.connection.receive([M.CW_ATTACK, Date.now(), target.id, 4, -1]);
        return hits.some(([attacker, entity]) => attacker === archer && entity === target);
    };
    const think = (ms) => {
        for (let i = 0; i < ms; i += 300) {
            t.mock.timers.tick(300);
            map.entities.mobAI.update();
        }
    };
    return { ...w, join, archer, addMob, wall, shoot, think, hits };
}

test('a bow hits what it can see, and nothing behind a wall', (t) => {
    const { map, addMob, wall, shoot } = setup(t);
    const mob = addMob(15, 10);
    assert.equal(shoot(mob), true);
    wall(13);
    assert.equal(shoot(mob), false);
    wall(13, 10);
    assert.equal(shoot(mob), true);
    // between two corners that touch
    const corner = addMob(11, 11);
    assert.equal(shoot(corner), true);
    map.grid[10][11] = 1;
    assert.equal(shoot(corner), true);
    map.grid[11][10] = 1;
    assert.equal(shoot(corner), false);
});

test('a skill that needs a target is not cast through a wall either', (t) => {
    const { archer, addMob, wall } = setup(t);
    const mob = addMob(15, 10);
    assert.equal(archer.canReach(mob), true);
    wall(13);
    assert.equal(archer.canReach(mob), false);
});

test('a mob that reaches further than one tile does not hit through a wall', (t) => {
    const { archer, addMob, wall, think, hits } = setup(t);
    const mob = addMob(12, 10);
    mob.setAttackRange(3);
    mob.aggro.aggroPlayer(archer);
    think(3000);
    assert.ok(hits.length > 0);
    wall(11);
    think(600);
    hits.length = 0;
    think(6000);
    assert.equal(hits.length, 0);
});

test('whoever is out of sight walks to where they can shoot', (t) => {
    const { map, archer, addMob, wall } = setup(t);
    const mob = addMob(15, 10);
    wall(13, 14);
    const spot = archer.followAttack(mob);
    assert.ok(spot && !(spot.x === archer.x && spot.y === archer.y));
    assert.ok(map.hasClearShot(spot.x, spot.y, mob.x, mob.y));
});

test('a mob with no way to its target goes home healed, every time', (t) => {
    const { archer, addMob, wall, think } = setup(t);
    const mob = addMob(15, 10);
    wall(13);
    for (let i = 0; i < 5; i++) {
        mob.aggro.aggroPlayer(archer);
        mob.stats.hp = 5000;
        think(4000);
        assert.deepEqual([mob.aiState, mob.hasTarget(), mob.stats.hp], [mobState.IDLE, false, mob.stats.hpMax], 'time ' + i);
    }
});

// The archer in a dead end, and a friend in the way.
function deadEnd(t) {
    const w = setup(t);
    for (const [x, y] of [[10, 9], [10, 11], [9, 10], [11, 9], [11, 11]]) w.map.grid[y][x] = 1;
    return w;
}

test('nor does it stand there when a friend blocks the only way to the archer', (t) => {
    const { join, archer, addMob, shoot, think } = deadEnd(t);
    const mob = addMob(14, 10);
    join('Friend', 11, 10);
    assert.equal(shoot(mob), true);
    assert.ok(mob.target === archer);
    mob.stats.hp = 5000;
    think(2400);
    assert.deepEqual([mob.target === archer, mob.stats.hp], [true, 5000]);
    think(1500);
    assert.deepEqual([mob.hasTarget(), mob.stats.hp], [false, mob.stats.hpMax]);
});

test('but one that other mobs keep from its target waits for its turn', (t) => {
    const { archer, addMob, think } = deadEnd(t);
    const first = addMob(11, 10), second = addMob(14, 10);
    first.aggro.aggroPlayer(archer);
    second.aggro.aggroPlayer(archer);
    think(9000);
    assert.equal(first.aiState, mobState.ATTACKING);
    assert.ok(second.target === archer);
});
