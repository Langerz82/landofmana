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
import { makeWorld } from '../helpers/gameworld.js';
import { mobState } from '../../js/core/constants.js';

test('an idle mob that is hit goes after whoever hit it', (t) => {
    const { map, join } = makeWorld(t);
    const p = join('Hero');
    const mob = map.entities.addMob(1, 184, 168, null);
    mob.addAttacker(p);
    mob.mobAI.checkHitAggro(mob, p);
    assert.equal(mob.aiState, mobState.AGGRO);
    assert.equal(mob.target, p);
});

function brawl(t) {
    const { world, map, join } = makeWorld(t, 2);
    const mob = map.entities.addMob(1, 184, 168, null);
    mob.stats.hpMax = mob.stats.hp = 10000;
    const hit = (player, damage) => {
        player.engage(mob);
        mob.aggro.aggroPlayer(player);
        world.handleDamage(mob, player, -damage, 0);
    };
    return { world, map, mob, hit, a: join('Aa'), b: join('Bb') };
}

test('a mob goes after whoever does the most damage, not who hits most often', (t) => {
    const { mob, hit, a, b } = brawl(t);
    for (let i = 0; i < 5; i++) hit(a, 10);
    assert.equal(mob.target.name, a.name);
    hit(b, 200);
    assert.equal(mob.target.name, b.name);
    assert.ok(b.isAttackedBy(mob) && !a.isAttackedBy(mob));
    for (let i = 0; i < 5; i++) hit(a, 10);
    assert.equal(mob.target.name, b.name);
});

test('a close call does not turn it around', (t) => {
    const { mob, hit, a, b } = brawl(t);
    hit(a, 100);
    hit(b, 105);
    assert.equal(mob.target.name, a.name);
    hit(b, 20);
    assert.equal(mob.target.name, b.name);
});

for (const [how, leave] of [
    ['is dead', ({ a }) => { a.isDead = true; }],
    ['has left the map', ({ map, a }) => map.entities.removePlayer(a, false)]
])
    test('it never turns to someone who ' + how, (t) => {
        const { map, mob, hit, a, b } = brawl(t);
        hit(a, 500);
        leave({ map, a });
        hit(b, 10);
        assert.equal(mob.target.name, b.name);
        hit(b, 10);
        assert.equal(mob.target.name, b.name);
    });

// Poison does its damage later, without an attack.
const poison = (world, mob, player) => world.handleDamage(mob, player, -10, 0);

test('an idle mob that is hurt by poison goes after whoever poisoned it', (t) => {
    const { world, mob, a } = brawl(t);
    poison(world, mob, a);
    assert.equal(mob.aiState, mobState.AGGRO);
    assert.equal(mob.target, a);
});

for (const [how, leave] of [
    ['is dead', ({ a }) => { a.isDead = true; }],
    ['has left the map', ({ map, a }) => map.entities.removePlayer(a, false)],
    ['is an admin', ({ a }) => { a.isAdmin = true; }]
])
    test('poison wakes nobody up when its caster ' + how, (t) => {
        const { world, map, mob, a } = brawl(t);
        leave({ map, a });
        poison(world, mob, a);
        assert.equal(mob.aiState, mobState.IDLE);
        assert.ok(!mob.hasTarget());
    });
