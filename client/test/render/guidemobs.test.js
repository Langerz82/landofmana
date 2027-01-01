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

// Which mobs share a guide arrow, and how the arrows carry on from one frame to the next
// (js/renderer/guidemobs.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import GuideMobs from '../../js/renderer/guidemobs.js';

const TILE = 16;
const RAT = 1;
const player = { x: 0, y: 0 };
// A mob `x`, `y` tiles from the player.
const rat = (id, x, y = 0) => ({ id, x: x * TILE, y: y * TILE, title: 'rat' });
const ids = (groups) => groups.map((g) => g.members.map((e) => e.id));

test('mobs near each other share an arrow, and the nearest three groups get one', () => {
    const guide = new GuideMobs(TILE);
    const rats = [rat(1, 40), rat(2, 42), rat(3, -50), rat(4, 0, 60), rat(5, 0, -70)];
    const groups = guide.group(RAT, rats, player);
    assert.deepEqual(ids(groups), [[1, 2], [3], [4]]);
    assert.equal(groups[0].x, 41 * TILE);
    guide.follow(groups, 1000);
    const [first] = guide.follow(groups, 1100);
    assert.equal(first.text, 'Rat x2');
});

test('an arrow stays with its group unless another is clearly closer', () => {
    const guide = new GuideMobs(TILE);
    const far = [rat(1, 40), rat(2, -42), rat(3, 0, 44)];
    guide.group(RAT, far, player);
    assert.deepEqual(ids(guide.group(RAT, [...far, rat(4, 0, -38)], player)), [[1], [2], [3]]);
    assert.deepEqual(ids(guide.group(RAT, [...far, rat(4, 0, -20)], player)), [[4], [1], [2]]);
});

test('a group whose lead has died keeps its arrow; one that is gone fades out', () => {
    const guide = new GuideMobs(TILE);
    const [a, b] = [rat(1, 40), rat(2, 42)];
    const frame = (mobs, now) => guide.follow(guide.group(RAT, mobs, player), now);
    frame([a, b], 1000);
    for (let now = 1100; now <= 2000; now += 100) frame([a, b], now);

    const [arrow, ...others] = frame([b], 2016);
    assert.equal(others.length, 0);
    assert.equal(arrow.a, 1); // not faded in again
    assert.ok(arrow.x > 41 * TILE && arrow.x < 42 * TILE); // on its way, not there at once

    const [fading] = frame([], 2116);
    assert.ok(fading.a > 0 && fading.a < 1);
    assert.deepEqual(frame([], 2400), []);
});

test('kinds no longer needed are forgotten', () => {
    const guide = new GuideMobs(TILE);
    guide.group(RAT, [rat(1, 40)], player);
    guide.keepOnly({ 2: true });
    assert.deepEqual(guide.groups, {});
});
