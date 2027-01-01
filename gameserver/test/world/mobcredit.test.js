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
import MobCallback from '../../js/callbacks/mobcallback.js';

const DAMAGE = 2; // index in shared/data/achievements.json

function setup(t) {
    const { world, map, join } = makeWorld(t);
    world.mobCallback = new MobCallback();
    map.entities.mobAI = { mobsToRespawn: [] };
    const addMob = (x) => {
        const mob = map.entities.addMob(1, x, 184, null);
        mob.stats.hpMax = mob.stats.hp = 1000;
        return mob;
    };
    const hit = (player, mob, damage) => {
        player.engage(mob);
        mob.aggro.aggroPlayer(player);
        world.handleDamage(mob, player, -damage, 0);
    };
    const damageOf = (player) => player.achievements[DAMAGE].total;
    const alice = join('Alice'), bob = join('Bob'), mob = addMob(168), other = addMob(184);
    // Alice does 700, Bob becomes the most hated, Alice moves on to `other`.
    const fight = () => {
        hit(alice, mob, 350);
        hit(alice, mob, 350);
        for (let i = 0; i < 3; i++) hit(bob, mob, 50);
        hit(alice, other, 1);
        assert.equal(mob.isAttackedBy(alice), false);
    };
    const finish = () => {
        for (let i = 0; i < 3; i++) hit(bob, mob, 50);
        assert.equal(mob.isDead, true);
    };
    return { map, alice, bob, mob, hit, damageOf, fight, finish };
}

test('a player who changed target still gets credit for the damage they did', (t) => {
    const { alice, bob, damageOf, fight, finish } = setup(t);
    fight();
    finish();
    assert.equal(damageOf(alice), 700);
    assert.equal(damageOf(bob), 300);
    assert.ok(alice.stats.exp.base > 0);
});

test('credit is given once, and only up to the mob\'s HP', (t) => {
    const { alice, mob, hit, damageOf } = setup(t);
    hit(alice, mob, 600);
    hit(alice, mob, 900);
    assert.equal(mob.isDead, true);
    assert.equal(damageOf(alice), 1000);
});

test('a player who died gets no credit', (t) => {
    const dead = setup(t);
    dead.fight();
    dead.alice.isDead = true;
    dead.finish();
    assert.equal(dead.damageOf(dead.alice), 0);
    assert.equal(dead.damageOf(dead.bob), 300);
});

test('a player who left the map gets no credit', (t) => {
    const gone = setup(t);
    gone.fight();
    gone.map.entities.removePlayer(gone.alice, false);
    gone.finish();
    assert.equal(gone.damageOf(gone.alice), 0);
    assert.equal(gone.damageOf(gone.bob), 300);
});

for (const [how, leave] of [
    ['died', ({ alice }) => { alice.isDead = true; }],
    ['left the map', ({ map, alice }) => map.entities.removePlayer(alice, false)]
])
    test('nor does one still listed as attacking it, who ' + how, (t) => {
        const s = setup(t);
        s.hit(s.alice, s.mob, 400);
        leave(s);
        s.mob.addAttacker(s.alice);
        s.hit(s.bob, s.mob, 600);
        assert.equal(s.mob.isDead, true);
        assert.equal(s.damageOf(s.alice), 0);
        assert.equal(s.alice.stats.exp.base, 0);
        assert.equal(s.damageOf(s.bob), 600);
    });
