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
// Going to another map, by door, town warp or admin warp
// (packets/movementhandler.js handleTeleportMap()).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import { Types } from '../../js/core/common.js';

const M = Types.Messages;
const START = { x: 40, y: 40 };
const WARP = -2;

function setup(t, parts) {
    const w = makeWorld(t, 3);
    for (const map of w.world.maps) {
        map.hasStartingPosition = () => map.index !== 2;
        map.getRandomStartingPosition = () => START;
    }
    const door = (more) => ({
        x: 160, y: 160, width: 32, height: 16, tmap: 1, tx: 320, ty: 320,
        minLevel: 0, maxLevel: 200, hasMinLevel: false, hasMaxLevel: false, rel: false, ...more
    });
    const p = w.join('Hero', parts);
    p.returnTo = null; // (joined without the client's first step)
    // Asks to go; the server's answer, [map, status, x, y], and what the player was told.
    const go = (map, portal = -1, x = -1, y = -1) => {
        const queue = p.map.entities.broadcaster.packets.get(p.id);
        queue.length = p.connection.got.length = 0;
        p.connection.receive([M.CW_TELEPORT_MAP, map, 0, x, y, portal]);
        const all = [...p.connection.got, ...queue];
        const told = all.filter((m) => m[0] === M.WC_NOTIFY).map((m) => m.slice(2).join(' '));
        const answer = all.find((m) => m[0] === M.WC_TELEPORT_MAP);
        return [answer && answer.slice(1, 5), ...told];
    };
    const arrive = () => {
        p.connection.got.length = 0;
        p.connection.receive([M.CW_TELEPORT_MAP, p.map.index, 1, -1, -1, -1]);
        const answer = p.connection.got.find((m) => m[0] === M.WC_TELEPORT_MAP);
        return answer && answer.slice(1, 5);
    };
    return { ...w, p, door, go, arrive, here: [0, -1, 168, 168] };
}

test('a door leads to its place on the other map', (t) => {
    const { world, map, p, door, go, arrive } = setup(t);
    map.doors = [door()];
    const mob = { type: 0, removeAttacker() {} };
    p.target = mob;
    assert.deepEqual(go(1, 0), [[1, 1, 328, 328]]);
    assert.equal(p.map, world.maps[1]);
    assert.ok(world.maps[1].entities.players.has(p.id) && !map.entities.players.has(p.id));
    assert.deepEqual([p.mapStatus, p.teleportPending, p.target], [0, true, null]);
    // asked again meanwhile: no answer
    assert.deepEqual(go(1), [undefined]);
    assert.deepEqual(arrive(), [1, 2, 328, 328]);
    assert.deepEqual([p.mapStatus, p.teleportPending], [2, false]);
    assert.equal(arrive(), undefined);
});

test('an edge door keeps the place along it', (t) => {
    const { map, p, door, go } = setup(t);
    map.doors = [door({ x: 160, y: 80, width: 1, height: 160, rel: true, ty: 80 })];
    p.setPosition(168, 200);
    assert.deepEqual(go(1, 0), [[1, 1, 328, 200]]);
});

test('a door is refused from afar, to another map, into a wall, or at the wrong level', (t) => {
    const { world, map, p, door, go, here } = setup(t);
    map.doors = [door(), door({ x: 400 }), door({ minLevel: 5, hasMinLevel: true }),
        door({ minLevel: 5, maxLevel: 9, hasMinLevel: true, hasMaxLevel: true }), door({ tx: 160, ty: 160 })];
    assert.deepEqual(go(2, 0), [here]);
    assert.deepEqual(go(1, 1), [here]);
    assert.deepEqual(go(1, 2), [here, 'TELEPORT_LEVEL_MIN 5']);
    assert.deepEqual(go(1, 3), [here, 'TELEPORT_LEVEL_REQUIRED 5 9']);
    world.maps[1].grid[10][10] = 1;
    assert.deepEqual(go(1, 4), [here]);
    assert.deepEqual(go(1, 5), [here]); // no such door
    p.level = 201;
    map.doors[0].maxLevel = 100;
    map.doors[0].hasMaxLevel = true;
    assert.deepEqual(go(1, 0), [here, 'TELEPORT_LEVEL_MAX 100']);
    assert.equal(p.map, map);
    assert.equal(p.teleportPending, false);
});

test('without a door only the town map can be reached, or this one again', (t) => {
    const { map, p, go, here, arrive } = setup(t);
    assert.deepEqual(go(1), [here]);
    assert.deepEqual(go(77), [here]);
    assert.deepEqual(go(1, WARP), [here, 'ADMIN_DENIED']);
    p.freeze = true;
    assert.deepEqual(go(0), [here]);
    p.freeze = false;
    assert.deepEqual(go(0), [[0, 1, 40, 40]]);
    assert.deepEqual(arrive(), [0, 2, 40, 40]);
    assert.equal(p.map, map);
});

test('a player stays where they are when the other map has no room at its start', (t) => {
    const { world, map, p, go, here } = setup(t);
    world.maps[0].getRandomStartingPosition = () => null;
    assert.deepEqual(go(0), [here]);
    assert.deepEqual([p.map === map, map.entities.players.has(p.id), p.teleportPending], [true, true, false]);
});

test('an admin can warp to a map or a tile of it, but not into a wall', (t) => {
    const { world, p, go, arrive, here } = setup(t);
    p.isAdmin = true;
    world.maps[1].grid[7][5] = 1;
    world.maps[1].name = 'cave';
    assert.deepEqual(go(1, WARP, 5, 7), [here, 'ADMIN_MESSAGE Cannot warp: tile 5,7 on cave is a collision tile.']);
    assert.deepEqual(go(1, WARP, 99, 7), [here, 'ADMIN_MESSAGE Cannot warp: tile 99,7 is outside cave (40x40).']);
    assert.deepEqual(go(2, WARP), [here]); // nowhere to land
    assert.deepEqual(go(1, WARP, 6, 7), [[1, 1, 104, 120]]);
    arrive();
    assert.deepEqual(go(2, WARP, 3, 3), [[2, 1, 56, 56]]);
    arrive();
    assert.deepEqual(go(1), [[1, 1, 40, 40]]);
});

test('the first step into the world is to where they left it, once', (t) => {
    const { map, p, go, arrive } = setup(t);
    p.returnTo = { map, x: 200, y: 216 };
    p.freeze = true;
    assert.deepEqual(go(0), [[0, 1, 200, 216]]);
    arrive();
    assert.deepEqual(go(0), [[0, 1, 40, 40]]);
});

test('the town warp is no way out of a fight, but a door is', (t) => {
    const { world, map, p, door, go, arrive, here } = setup(t);
    map.doors = [door()];
    p.lastPvpHit = Date.now();
    assert.deepEqual(go(0), [here, 'TELEPORT_IN_COMBAT']);
    assert.deepEqual([p.x, p.y, p.teleportPending], [168, 168, false]);
    assert.deepEqual(go(1, 0), [[1, 1, 328, 328]]);
    arrive();
    assert.deepEqual(go(0), [[1, -1, 328, 328], 'TELEPORT_IN_COMBAT']);
    assert.equal(p.map, world.maps[1]);
    p.lastPvpHit = Date.now() - 60 * 1000;
    assert.deepEqual(go(0), [[0, 1, 40, 40]]);
});

test('nor for the one who attacked, though they still regain health', (t) => {
    const { join, p, go, here } = setup(t);
    const victim = join('Victim');
    victim.stats.hp = victim.stats.hpMax = 100;
    victim.onDamage(p, 10, 0, 0, true);
    assert.deepEqual(go(0), [here, 'TELEPORT_IN_COMBAT']);
    assert.deepEqual([p.isInCombat(), victim.isInCombat()], [false, true]);
    p.lastPvpAttack = Date.now() - 60 * 1000;
    assert.deepEqual(go(0), [[0, 1, 40, 40]]);
});

test('nor is it while a monster is after the player', (t) => {
    const { p, go, here } = setup(t);
    p.attackers.set(7, { id: 7, type: Types.EntityTypes.MOB, removeAttacker() {} });
    assert.deepEqual(go(0), [here, 'TELEPORT_IN_COMBAT']);
    p.isAdmin = true;
    assert.deepEqual(go(0), [[0, 1, 40, 40]]);
});

test('a player back in the middle of a fight goes to where they were, not to town', (t) => {
    const { world, map, p, door, go, arrive } = setup(t);
    map.doors = [door()];
    go(1, 0);
    arrive();
    // as Player.rejoin() leaves them
    p.mapStatus = 0;
    p.returnTo = { map: world.maps[1], x: 200, y: 216 };
    p.lastPvpHit = Date.now();
    assert.deepEqual(go(0), [[1, -1, 328, 328], 'TELEPORT_IN_COMBAT']);
    assert.deepEqual(go(1), [[1, 1, 200, 216]]);
    assert.deepEqual(arrive(), [1, 2, 200, 216]);
});

test('a refused request does not lose them their place in the fight', (t) => {
    const { world, map, p, door, go, arrive } = setup(t);
    map.doors = [door()];
    p.setPosition(400, 400);
    p.mapStatus = 0;
    p.returnTo = { map, x: 400, y: 400 };
    p.lastPvpHit = Date.now();
    assert.deepEqual(go(1, 0), [[0, -1, 400, 400]]); // not at that door
    assert.deepEqual(go(0), [[0, 1, 400, 400]]);
    assert.deepEqual(arrive(), [0, 2, 400, 400]);
    // and it is used up once they are in
    assert.equal(p.returnTo, null);
    assert.equal(p.map, world.maps[0]);
});

test('what was still to be sent about the player goes with them to the next map', (t) => {
    const { world, map, p, join, door, arrive } = setup(t);
    const other = join('Other');
    map.doors = [door()];
    const deliver = (on) => {
        p.connection.got.length = 0;
        on.entities.processPackets();
        return p.connection.got.flat();
    };
    while (deliver(map).length > 0);
    p.items.receiveGold(70);
    p.modHp(-5);
    other.modHp(-3);
    map.entities.sendNeighbours(other, other.despawn());
    p.connection.receive([M.CW_TELEPORT_MAP, 1, 0, -1, -1, 0]);
    assert.equal(p.map, world.maps[1]);
    arrive();
    const got = deliver(world.maps[1]);
    const gold = got.filter((m) => m[0] === M.WC_GOLD);
    assert.equal(gold.length, 1);
    assert.equal(gold[0][1], p.items.gold[0]);
    assert.deepEqual(got.filter((m) => m[0] === M.WC_CHANGEPOINTS).map((m) => m[1]), [p.id]);
    assert.equal(got.filter((m) => m[0] === M.WC_DESPAWN).length, 0);
});

test('a new player gets in with monsters already after them', (t) => {
    const { p, go, arrive } = setup(t);
    p.mapStatus = 0;
    p.attackers.set(7, { id: 7, type: Types.EntityTypes.MOB, removeAttacker() {} });
    assert.deepEqual(go(0), [[0, 1, 40, 40]]);
    assert.deepEqual(arrive(), [0, 2, 40, 40]);
});

test('an attack held for the last map does not land on the next one', (t) => {
    const { map, p, door, go } = setup(t);
    map.doors = [door()];
    p.nextAttackTime = Date.now() + 60 * 1000;
    t.after(() => clearTimeout(p.pendingAttack));
    p.connection.receive([M.CW_ATTACK, Date.now(), 1, 2, -1]);
    assert.ok(p.pendingAttack);
    go(1, 0);
    assert.equal(p.pendingAttack, null);
});

// Logged in, and nothing sent yet, with a monster beside them.
function loggingIn(t, parts) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1760000000000 });
    const s = setup(t, parts);
    const { world, map, p } = s;
    p.stats.hpMax = 100000;
    p.stats.hp = 50000;
    p.mapStatus = 0;
    p.returnTo = { map, x: p.x, y: p.y };
    const mob = map.entities.addMob(1, p.x + 16, p.y, null);
    mob.isAggressive = true;
    const pass = (ms) => {
        for (let i = 0; i < ms; i += 300) {
            t.mock.timers.tick(300);
            map.entities.mobAI.update();
        }
        world.regenTick();
    };
    return { ...s, mob, pass };
}

test('monsters leave a player alone who is still loading the map', (t) => {
    const { p, mob, pass, go, arrive } = loggingIn(t);
    pass(20000);
    mob.aggro.aggroPlayer(p); // however it comes about
    go(0);
    pass(600000);
    assert.deepEqual([mob.hasTarget(), p.stats.hp], [false, 50000]);
    arrive();
    pass(3000);
    assert.ok(mob.target === p && p.stats.hp < 50000);
});

test('one that was already fighting them waits until they are back', (t) => {
    const { p, mob, pass } = loggingIn(t);
    p.mapStatus = 2;
    pass(3000);
    p.mapStatus = 0; // (as Player.rejoin() leaves them)
    const { hp } = p.stats;
    assert.ok(mob.target === p && hp < 50000);
    pass(30000);
    assert.ok(mob.target === p);
    assert.equal(p.stats.hp, hp);
    p.mapStatus = 2;
    pass(3000);
    assert.ok(p.stats.hp < hp);
});

test('but turns to someone else who hits it meanwhile', (t) => {
    const { world, p, mob, join } = loggingIn(t);
    const other = join('Other');
    mob.stats.hp = mob.stats.hpMax = 100000;
    p.mapStatus = 2;
    mob.aggro.aggroPlayer(p);
    world.handleDamage(mob, p, -500, 0);
    assert.ok(mob.target === p);
    p.mapStatus = 0;
    mob.aggro.aggroPlayer(other);
    world.handleDamage(mob, other, -5, 0);
    assert.ok(mob.target === other);
});

test('another player can neither hit one who is loading, nor cast on them', (t) => {
    const { map, p, join } = loggingIn(t);
    const enemy = join('Enemy');
    map.pvp = true;
    p.level = enemy.level = 30;
    enemy.setPosition(p.x - 16, p.y);
    enemy.stats.hp = enemy.stats.hpMax = 100000; // (a critical hit could kill them, and the dead have no attackers)
    const attack = (from, to) => {
        t.mock.timers.tick(1100);
        from.connection.receive([M.CW_ATTACK, Date.now(), to.id, from === enemy ? 4 : 3, -1]);
        return to.isAttackedBy(from);
    };
    const { combatHandler } = enemy.packetHandler;
    assert.deepEqual([attack(enemy, p), attack(p, enemy), combatHandler.canAttackTarget(enemy, p)], [false, false, false]);
    p.onDamage(enemy, 100, 0, 0, false); // poison
    assert.equal(p.stats.hp, 50000);
    p.mapStatus = 2;
    assert.deepEqual([attack(enemy, p), attack(p, enemy), combatHandler.canAttackTarget(enemy, p)], [true, true, true]);
    p.onDamage(enemy, 100, 0, 0, false);
    assert.ok(p.stats.hp < 50000);
});

test('nor do they heal while loading', (t) => {
    const FLASK = 34;
    const flask = { slot: 0, kind: FLASK, count: 5, durability: 0, durabilityMax: 0, experience: 0 };
    const { p, pass, mob } = loggingIn(t, { inventory: [flask] });
    mob.isAggressive = false;
    const drink = () => {
        p.connection.receive([M.CW_ITEMSLOT, 0, 0, 0, 1]);
        return p.items.inventory.hasItemCount(FLASK);
    };
    pass(3000);
    assert.deepEqual([p.stats.hp, drink()], [50000, 5]);
    p.mapStatus = 2;
    assert.equal(drink(), 4);
    const { hp } = p.stats;
    assert.ok(hp > 50000);
    pass(3000);
    assert.ok(p.stats.hp > hp);
});

test('the dead cannot leave, but are told so', (t) => {
    const { map, p, door, go, here } = setup(t);
    map.doors = [door()];
    p.isDead = true;
    assert.deepEqual(go(1, 0), [here]);
    assert.deepEqual(go(0), [here]);
    assert.equal(p.map === map, true);
});
