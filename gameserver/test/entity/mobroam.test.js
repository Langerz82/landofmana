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

// Monsters wandering about (entity/mob/mobaistate.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import { mobState } from '../../js/core/constants.js';

const at = (tile) => tile * 16 + 8;

// A mob on tile (10, 10), with a wall at x = 11 that is open only at y = `gap`.
function setup(t, gap) {
    const { map } = makeWorld(t);
    const mob = map.entities.addMob(1, at(10), at(10), null);
    for (let y = 7; y <= 13; y++) map.grid[y][11] = y === gap ? 0 : 1;
    return mob;
}

test('a roam goes ahead when its path is no more than twice the distance', (t) => {
    const mob = setup(t, 9);
    // 2 tiles away, 4 to walk
    mob.aiHandler.goRoam({ x: at(12), y: at(10) }, 2);
    assert.ok(mob.isMovingPath());
    assert.equal(mob.aiState, mobState.ROAMING);
    assert.deepEqual([mob.spawnX, mob.spawnY], [at(12), at(10)]);
});

test('a roam with a longer way around never starts, and the mob keeps its home', (t) => {
    const mob = setup(t, 8);
    const told = t.mock.method(mob.map.entities, 'sendNeighbours', () => {});
    // 2 tiles away, 6 to walk
    mob.aiHandler.goRoam({ x: at(12), y: at(10) }, 2);
    assert.equal(told.mock.callCount(), 0);
    assert.ok(!mob.isMovingPath());
    assert.equal(mob.aiState, mobState.IDLE);
    assert.deepEqual([mob.x, mob.y], [at(10), at(10)]);
    assert.deepEqual([mob.spawnX, mob.spawnY], [at(10), at(10)]);
    assert.ok(mob.aiHandler.canRoam());
});

test('the spot is picked in pixels, and the way there judged in tiles', (t) => {
    const mob = setup(t, 8);
    const picked = t.mock.fn(() => ({ x: at(12), y: at(10) }));
    mob.area = { _getRandomPositionForEntity: picked, containsPath: () => true };
    const goRoam = t.mock.method(mob.aiHandler, 'goRoam');
    // it gets its chance (0), at the furthest distance: 6 tiles
    const rolls = [0, 0.999];
    t.mock.method(Math, 'random', () => rolls.shift() ?? 0.5);
    mob.map.entities.mobAI.Roaming([{ x: at(5), y: at(5) }]);
    assert.equal(picked.mock.calls[0].arguments[1], 6 * 16);
    assert.equal(goRoam.mock.calls[0].arguments[1], 6);
    // 6 to walk, 12 allowed
    assert.equal(mob.aiState, mobState.ROAMING);
});

test('a mob with nowhere to go stops looking, one whose spot is taken tries again', (t) => {
    const mob = setup(t, 8);
    const { mobAI } = mob.map.entities;
    let spot = null;
    const picked = t.mock.fn(() => spot);
    mob.area = { _getRandomPositionForEntity: picked, containsPath: () => true };
    const roam = () => {
        const rolls = [0];
        const random = t.mock.method(Math, 'random', () => rolls.shift() ?? 0.5);
        picked.mock.resetCalls();
        mobAI.Roaming([{ x: at(5), y: at(5) }]);
        random.mock.restore();
        return picked.mock.callCount();
    };
    assert.equal(roam(), 1);

    spot = { x: at(12), y: at(10) };
    t.mock.method(mobAI, '_isRoamSpotFree', () => false);
    assert.equal(roam(), 10);
    assert.ok(!mob.isMovingPath());
});

test('a roam only looks for a short path, anything else looks further', (t) => {
    const mob = setup(t);
    // the way around the wall is outside the 3 tiles around the two ends
    for (let y = 5; y <= 15; y++) mob.map.grid[y][11] = 1;
    mob.area = { containsPath: () => true };
    const grids = t.mock.method(mob.map.entities.pathfinder, 'getShortGrid');
    const margins = () => grids.mock.calls.map((c) => c.arguments[3]);

    // (a distance that the detour check lets through)
    mob.aiHandler.goRoam({ x: at(12), y: at(10) }, 100);
    assert.deepEqual(margins(), [3]);
    assert.ok(!mob.isMovingPath());
    assert.equal(mob.aiState, mobState.IDLE);
    assert.deepEqual([mob.spawnX, mob.spawnY], [at(10), at(10)]);

    grids.mock.resetCalls();
    mob.go(at(12), at(10));
    assert.deepEqual(margins(), [3, 12]);
    assert.ok(mob.isMovingPath());
});

test('findPath looks in as many grids as it is told to, both by default', (t) => {
    const mob = setup(t);
    const { entities, grid, height } = mob.map;
    for (let y = 0; y < height; y++) grid[y][11] = 1; // no way through at all
    const grids = t.mock.method(entities.pathfinder, 'getShortGrid');
    const margins = (...maxGrids) => {
        grids.mock.resetCalls();
        assert.equal(entities.findPath(mob, at(12), at(10), [], ...maxGrids), null);
        return grids.mock.calls.map((c) => c.arguments[3]);
    };
    assert.deepEqual(margins(1), [3]);
    assert.deepEqual(margins(2), [3, 12]);
    assert.deepEqual(margins(), [3, 12]);
});

test('a straight line or a single turn is found without copying a grid', (t) => {
    const mob = setup(t, 9);
    const { entities } = mob.map;
    const grids = t.mock.method(entities.pathfinder, 'getShortGrid');
    assert.deepEqual(entities.findPath(mob, at(5), at(10)), [[at(10), at(10)], [at(5), at(10)]]);
    assert.deepEqual(entities.findPath(mob, at(5), at(14)), [[at(10), at(10)], [at(10), at(14)], [at(5), at(14)]]);
    assert.equal(grids.mock.callCount(), 0);
});
