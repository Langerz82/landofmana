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
import Updater from '../../js/map/updater.js';
import Types from '../../shared/js/gametypes.js';
import SkillData from '../../shared/data/skills2.json' with { type: 'json' };
import { pack } from '../../shared/js/packets.js';

const EXPS = ['base', 'attack', 'defense', 'move', 'sword', 'bow', 'hammer', 'axe', 'logging', 'mining'];
const skillId = (name) => SkillData.findIndex((s) => s.name === name);
const VENOM = skillId('Venom Strike');
const M = Types.Messages;
const LEFT = 3;
const send = (p, ...message) => p.connection.receive(message);
const RIGHT = 4;

// Alice and Bob, both level 25, next to each other on the PvP map.
function setup(t) {
    const { world, map, sent, join } = makeWorld(t);
    map.pvp = true;
    let base = 0;
    while (Types.getLevel(base) < 25) base += 500;
    const info = { exps: Object.fromEntries(EXPS.map((n) => [n, n === 'base' ? base : 0])) };
    const alice = join('Alice', { info }), bob = join('Bob', { info });
    bob.setPosition(184, 168);
    alice.attackedTime = { tryUse: () => true };
    const messages = [];
    map.entities.sendBroadcast = (m) => messages.push(JSON.stringify(pack(m.serialize())));
    const killMessages = () => messages.filter((m) => m.includes('COMBAT_PLAYERKILLED')).length;
    const hit = () => alice.packetHandler.combatHandler.handleHitEntity(alice, [0, bob.id, RIGHT, -1]);
    return { world, map, sent, join, alice, bob, hit, killMessages };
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

// Poisoned by Alice, who has left the game before it kills; Bob's gold is hers.
function killAfterLeaving(t, back) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1760000000000 });
    const { world, sent, join, alice, bob } = setup(t);
    bob.items.gold[0] = 1000;
    alice.connection.drop();
    assert.ok(!world.getPlayerByName('Alice'));
    t.mock.timers.tick(1001); // (an account can't enter again within a second)
    const newer = back && join('Alice');
    sent.length = 0;
    world.handleDamage(bob, alice, -100000, 0);
    assert.equal(bob.isDead, true);
    const lost = 1000 - bob.items.gold[0];
    assert.ok(lost > 0);
    const waiting = sent.filter((m) => m[0] === Types.UserMessages.WU_ADD_PLAYER_GOLD);
    return { lost, waiting, newer };
}

test('gold won by someone who has left waits for them with the userserver', (t) => {
    const { lost, waiting } = killAfterLeaving(t, false);
    assert.deepEqual(waiting.map((m) => m.slice(1)), [['Alice', lost]]);
});

test('gold won by someone who has left and come back is theirs at once', (t) => {
    const { lost, waiting, newer } = killAfterLeaving(t, true);
    assert.equal(newer.items.gold[0], lost);
    assert.equal(waiting.length, 0);
});

test('a death to a monster is not a PvP death', (t) => {
    const { world, map, bob, killMessages } = setup(t);
    map.entities.mobAI = { mobsToRespawn: [] };
    const mob = map.entities.addMob(1, 200, 168, null);
    world.handleDamage(bob, mob, -100000, 0);
    assert.equal(bob.isDead, true);
    assert.deepEqual(bob.pStats, [0, 0]);
    assert.equal(killMessages(), 0);
});

test('no player can be hurt outside the PvP map', (t) => {
    const { map, bob, hit } = setup(t);
    map.pvp = false;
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

test('a stunned player can not move, attack or use skills until it ends', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { alice, bob } = setup(t);
    bob.attackedTime = { tryUse: () => true };
    alice.setPosition(168, 168);
    bob.setMoveAnchor(184, 168, Date.now() - 5000);
    const act = () => {
        const hp = alice.stats.hp;
        send(bob, M.CW_ATTACK, Date.now(), alice.id, LEFT, -1);
        send(bob, M.CW_SKILL, VENOM, alice.id);
        send(bob, M.CW_MOVE, Date.now() - 1000, bob.id, 0, RIGHT, 200, 168);
        t.mock.timers.tick(200);
        return [alice.stats.hp < hp, alice.activeEffects.length, bob.x];
    };
    // an attack waiting for the end of a walk doesn't slip through either
    bob.path = [[184, 168], [248, 168]];
    bob.attackQueue = [Date.now(), alice.id, LEFT, -1];
    const before = alice.stats.hp;
    alice.effectHandler.cast(skillId('Daze'), bob, bob.x, bob.y);
    assert.equal(bob.freeze, true);
    assert.equal(alice.stats.hp, before);
    assert.deepEqual(act(), [false, 0, 184]);
    alice.effectHandler.skillEffects[0].endEffects();
    assert.equal(bob.freeze, false);
    // the time spent stunned doesn't count as walking time
    send(bob, M.CW_MOVE, Date.now() - 1000, bob.id, 0, RIGHT, 248, 168);
    t.mock.timers.tick(200);
    assert.equal(bob.x, 184);
    bob.setMoveAnchor(184, 168, Date.now() - 5000);
    assert.deepEqual(act(), [true, 1, 200]);
});

test('a player killed while walking does not get a last hit in', (t) => {
    const { world, alice, bob } = setup(t);
    bob.attackedTime = { tryUse: () => true };
    bob.path = [[184, 168], [248, 168]];
    bob.attackQueue = [Date.now(), alice.id, LEFT, -1];
    const { hp } = alice.stats;
    world.handleDamage(bob, alice, -100000, 0);
    assert.equal(bob.isDead, true);
    assert.equal(alice.stats.hp, hp);
});

test('Explosive Attack hits what is near the hit, not whatever it was aimed at', (t) => {
    const { map, alice } = setup(t);
    map.entities.mobAI = { mobsToRespawn: [], checkHitAggro() {} };
    const mob = (x, y) => {
        const m = map.entities.addMob(1, x, y, null);
        m.stats.hp = m.stats.hpMax = 1e6;
        return m;
    };
    const [near, beside, far] = [mob(184, 184), mob(200, 184), mob(520, 520)];
    const swing = (x, y, target) => {
        const hp = [near, beside, far].map((m) => m.stats.hp);
        alice.setPosition(x, y);
        alice.packetHandler.combatHandler.handleHitEntity(alice, [0, target.id, RIGHT, -1]);
        return [near, beside, far].map((m, i) => m.stats.hp < hp[i]);
    };
    const cast = () => {
        alice.setPosition(168, 184);
        alice.setOrientation(RIGHT);
        alice.skills[skillId('Explosive Attack')].skillCooldown.lastTime = 0;
        // (on its own it is refused: see the next test)
        alice.packetHandler.skillActionHandler.handleSkill([skillId('Explosive Attack'), near.id]);
        assert.equal(alice.activeEffects.length, 1);
    };
    cast();
    assert.deepEqual(swing(168, 184, near), [true, true, false]);
    cast();
    assert.deepEqual(swing(504, 520, far), [false, false, true]);
});

test('an attack skill only comes with a hit, and is over with it', (t) => {
    const { alice, bob } = setup(t);
    const active = (p) => p.activeEffects.map((e) => SkillData[e.skillId].name);
    alice.setOrientation(RIGHT);
    // on its own it would wait for the next hit, however long that took
    send(alice, M.CW_SKILL, skillId('Deadly Attack'), bob.id);
    send(alice, M.CW_SKILL, skillId('Explosive Attack'), bob.id);
    assert.deepEqual(active(alice), []);
    send(alice, M.CW_SKILL, skillId('Shield'), 0);
    send(alice, M.CW_SKILL, skillId('Weaken'), bob.id);
    assert.deepEqual([active(alice), active(bob)], [['Shield'], ['Weaken']]);
    const skill = alice.skills[skillId('Deadly Attack')];
    const xp = skill.skillXP;
    alice.packetHandler.combatHandler.handleHitEntity(alice, [0, bob.id, RIGHT, skillId('Deadly Attack')]);
    assert.equal(skill.skillXP, xp + 1);
    assert.deepEqual(active(alice), ['Shield']);
});

test('an enemy skill can not be cast on yourself, others still can', (t) => {
    const { alice } = setup(t);
    send(alice, M.CW_SKILL, skillId('Thunderclap'), alice.id);
    assert.equal(alice.activeEffects.length, 0);
    send(alice, M.CW_SKILL, skillId('Shield'), alice.id);
    assert.equal(alice.activeEffects.length, 1);
});

test('a player can not go back to where a walk started in an instant', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1760000000000 });
    t.mock.method(performance, 'now', () => Date.now()); // the walk's own clock
    const { map, alice } = setup(t);
    const updater = new Updater(map);
    const walk = (ms) => {
        for (let i = 0; i < ms; i += 10) {
            t.mock.timers.tick(10);
            updater.update();
        }
    };
    const start = (...message) => {
        alice.setPosition(168, 200);
        alice.setMoveAnchor(168, 200);
        send(alice, ...message);
    };
    const stop = (state, x) => {
        send(alice, M.CW_MOVE, Date.now() - 1000, alice.id, state, RIGHT, x, 200);
        t.mock.timers.tick(200);
        return alice.x;
    };
    const walks = [
        [0, () => start(M.CW_MOVE, Date.now() - 1000, alice.id, 1, RIGHT, 168, 200)],
        [2, () => start(M.CW_MOVEPATH, Date.now() - 1000, alice.id, RIGHT, 0, [[168, 200], [568, 200]])]
    ];
    for (const [state, begin] of walks) {
        begin();
        walk(2500);
        const there = alice.x;
        assert.ok(there > 340);
        assert.equal(stop(state, 168), there);
        // a stop that took half a second to arrive is still fine
        begin();
        walk(2500);
        const honest = alice.x - 45;
        assert.equal(stop(state, honest), honest);
    }
});

test('a stunned monster stands still, then carries on along its path', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1760000000000 });
    t.mock.method(performance, 'now', () => Date.now());
    const { map, alice } = setup(t);
    map.entities.mobAI = { mobsToRespawn: [] };
    const mob = map.entities.addMob(1, 200, 200, null);
    mob.setPath([[200, 200], [248, 200], [248, 248]]);
    const updater = new Updater(map);
    const walk = (ms) => {
        for (let i = 0; i < ms; i += 10) {
            t.mock.timers.tick(10);
            updater.update();
        }
        return [mob.x, mob.y];
    };
    const [x] = walk(200);
    assert.ok(x > 200 && x < 248);
    alice.effectHandler.cast(skillId('Daze'), mob, mob.x, mob.y);
    assert.deepEqual(walk(3000), [x, 200]);
    alice.effectHandler.skillEffects[0].endEffects();
    assert.ok(walk(50)[0] - x < 10); // no catching up
    assert.deepEqual(walk(4000), [248, 248]);
});

test('disconnecting is no way out of a fight', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { map, sent, alice, bob, hit } = setup(t);
    bob.items.gold[0] = 1000;
    bob.connection.lose();
    for (let i = 0; i < 500 && !bob.isDead; i++) hit();
    assert.equal(bob.isDead, true);
    assert.ok(alice.items.gold[0] > 0);
    sent.length = 0;
    t.mock.timers.tick(10000);
    assert.ok(!map.entities.players.has(bob.id));
    const save = sent.find((m) => m[0] === Types.UserMessages.WU_SAVE_PLAYER_DATA && m[1] === 'Bob');
    assert.equal(save[2][1].gold, 1000 - alice.items.gold[0]);
});

test('a mob lets go of a player who leaves, whatever a mob of its id does on another map', (t) => {
    const { world, map, join } = makeWorld(t, 3);
    const alice = join('Alice');
    const [there, here] = [map, world.maps[1]].map((m) => m.entities.addMob(1, 184, 168, null));
    assert.equal(there.id, here.id);
    const go = (m) => alice.packetHandler.movementHandler._moveToMap(world.maps[m], { x: 168, y: 168 });
    go(1);
    alice.mapStatus = 2; // has loaded it
    there.addAttacker(alice); // her poison is still on it
    here.aggro.aggroPlayer(alice);
    there.respawner.returnToSpawn();
    assert.equal(alice.isAttackedBy(here), true);
    go(2);
    assert.equal(here.hasTarget(), false);
});

test('a cast tells the player how far the skill is', (t) => {
    const { map, alice } = setup(t);
    const SHIELD = skillId('Shield');
    const told = () => map.entities.broadcaster.packets.get(alice.id)
        .filter((m) => m[0] === M.WC_SKILL_XP).map((m) => m.slice(2));
    send(alice, M.CW_SKILL, SHIELD, 0);
    assert.deepEqual(told(), [[SHIELD, 1]]);
    // the one that takes it to level 2
    const skill = alice.skills[SHIELD];
    skill.skillXP = Types.skillExp[1] - 1;
    skill.xp(1);
    assert.equal(skill.skillLevel, 2);
    assert.deepEqual(told().at(-1), [SHIELD, Types.skillExp[1]]);
});

test('killing the same player again counts only after a while', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1760000000000 });
    const { world, alice, bob, hit, killMessages } = setup(t);
    const kill = () => {
        bob.respawn();
        for (let i = 0; i < 500 && !bob.isDead; i++) hit();
        assert.equal(bob.isDead, true);
        return [alice.pStats[0], bob.pStats[1]];
    };
    for (let i = 0; i < 3; i++) assert.deepEqual(kill(), [1, 1]);
    assert.equal(killMessages(), 3);
    t.mock.timers.tick(9 * 60 * 1000);
    assert.deepEqual(kill(), [1, 1]);
    t.mock.timers.tick(60 * 1000);
    assert.deepEqual(kill(), [2, 2]);
    assert.deepEqual(kill(), [2, 2]);
    // someone else, and the other way round
    assert.equal(world.killCount.counts(alice, { name: 'Cat' }), true);
    assert.equal(world.killCount.counts(bob, alice), true);
});

test('a player is stunned for 3 seconds at most, a monster for as long as the skill says', (t) => {
    const { map, alice, bob } = setup(t);
    const mob = map.entities.addMob(1, 168, 184, null);
    const lasts = (name, level, target) => {
        alice.skills[skillId(name)].skillLevel = level;
        alice.effectHandler.cast(skillId(name), target, target.x, target.y);
        return alice.effectHandler.skillEffects.at(-1).duration;
    };
    assert.deepEqual([1, 3, 10].map((level) => lasts('Daze', level, bob)), [1000, 3000, 3000]);
    assert.equal(lasts('Daze', 10, mob), 10000);
    assert.deepEqual([5, 10].map((level) => lasts('Thunderclap', level, bob)), [2000, 3000]);
    assert.equal(lasts('Thunderclap', 10, mob), 4000);
    assert.equal(lasts('Venom Strike', 10, bob), 10000);
});
