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
import ItemRoom from '../../js/items/itemroom.js';
import Scheduler from '../../js/core/scheduler.js';
import MobCallback from '../../js/callbacks/mobcallback.js';
import Types from '../../shared/js/gametypes.js';
import SkillData from '../../shared/data/skills2.json' with { type: 'json' };

const EXPS = ['base', 'attack', 'defense', 'move', 'sword', 'bow', 'hammer', 'axe', 'logging', 'mining'];
const VENOM = SkillData.findIndex((s) => s.name === 'Venom Strike');
const RIGHT = 4;

// Alice and Bob, both level 25, next to each other on the PvP map.
function setup(t) {
    const { world, map, sent, join } = makeWorld(t);
    map.groupName = 'map3';
    let base = 0;
    while (Types.getLevel(base) < 25) base += 500;
    const info = { exps: Object.fromEntries(EXPS.map((n) => [n, n === 'base' ? base : 0])) };
    const alice = join('Alice', { info }), bob = join('Bob', { info });
    bob.setPosition(184, 168);
    alice.attackedTime = { isOver: () => true };
    const messages = [];
    map.entities.sendBroadcast = (m) => messages.push(JSON.stringify(m.serialize()));
    const killMessages = () => messages.filter((m) => m.includes('COMBAT_PLAYERKILLED')).length;
    const hit = () => alice.packetHandler.combatHandler.handleHitEntity(alice, [0, bob.id, RIGHT, -1]);
    return { world, map, sent, alice, bob, hit, killMessages };
}

test('killing a player by hitting them counts once for both, and is saved', (t) => {
    const { sent, alice, bob, hit, killMessages } = setup(t);
    for (let i = 0; i < 500 && !bob.isDead; i++) hit();
    assert.equal(bob.isDead, true);
    hit(); // the dead can't be killed again
    assert.deepEqual([alice.pStats, bob.pStats], [[1, 0], [0, 1]]);
    assert.equal(killMessages(), 1);
    sent.length = 0;
    alice.save(true);
    assert.ok(JSON.stringify(sent).includes('"pStats":{"pvpKills":1,"pvpDeaths":0}'));
});

test('a player who dies of poison counts as killed by whoever poisoned them', (t) => {
    const { alice, bob, killMessages } = setup(t);
    bob.stats.hp = 30;
    alice.effectHandler.cast(VENOM, bob, bob.x, bob.y);
    for (let s = 1; s <= 12; s++) Scheduler.tick(Date.now() + s * 1000);
    for (let i = 0; i < 12 && !bob.isDead; i++) Scheduler.tick(Date.now() + 60000);
    assert.equal(bob.isDead, true);
    assert.deepEqual([alice.pStats, bob.pStats], [[1, 0], [0, 1]]);
    assert.equal(killMessages(), 1);
});

test('a death to a monster is not a PvP death', (t) => {
    const { world, map, bob, killMessages } = setup(t);
    world.mobCallback = new MobCallback();
    map.entities.mobAI = { mobsToRespawn: [] };
    const mob = map.entities.addMob(1, 200, 168, null);
    world.handleDamage(bob, mob, -100000, 0);
    assert.equal(bob.isDead, true);
    assert.deepEqual(bob.pStats, [0, 0]);
    assert.equal(killMessages(), 0);
});

test('no player can be hurt outside the PvP map', (t) => {
    const { map, bob, hit } = setup(t);
    map.groupName = 'map1';
    const hp = bob.stats.hp;
    for (let i = 0; i < 20; i++) hit();
    assert.equal(bob.stats.hp, hp);
});

test('a player killed in PvP drops one of their items, however many they carry', (t) => {
    const { map, alice, bob, hit } = setup(t);
    const items = [201, 202, 203];
    items.forEach((kind, slot) => bob.items.inventory.setItem(slot, new ItemRoom([kind, 3, 900, 900, 0])));
    for (let i = 0; i < 500 && !bob.isDead; i++) hit();
    assert.equal(bob.isDead, true);
    const kept = bob.items.inventory.rooms.filter(Boolean).map((i) => i.itemKind);
    const dropped = [...map.entities.items.values()].map((i) => i.room.itemKind);
    assert.equal(dropped.length, 1);
    assert.deepEqual([...kept, ...dropped].sort(), items);
    assert.equal(alice.isDead, false);
});
