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

// transition.js reads performance.now(): a clock the tests move by hand.
let time = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => time }, configurable: true });
const { default: Transition } = await import('../../js/entity/entitymoving/transition.js');
const { MAX_CATCHUP_MS } = await import('../../js/constants.js');

// How far an entity gets in `ms` at 10 ms a pixel, on a display that draws
// every `frame` ms.
function walk(ms, frame) {
    const entity = { x: 0 };
    const t = new Transition(entity);
    const start = time;
    t.start((e, dir) => void (e.x += dir), null, 1, 10);
    while (time < start + ms) {
        time = Math.min(time + frame, start + ms);
        t.step();
    }
    return entity.x;
}

test('an entity covers the same distance at any frame rate', () => {
    const at60 = walk(1000, 1000 / 60);
    assert.ok(Math.abs(at60 - 100) <= 2, 'about 100 pixels, got ' + at60);
    for (const fps of [20, 30, 144]) {
        const x = walk(1000, 1000 / fps);
        assert.ok(Math.abs(x - at60) <= 2, fps + ' fps: ' + x + ', 60 fps: ' + at60);
    }
});

test('a long stall is caught up by MAX_CATCHUP_MS at most', () => {
    const x = walk(60000, 60000);
    assert.ok(x <= MAX_CATCHUP_MS / 10, 'moved ' + x + ' pixels');
});

test('time spent held (stunned) is not caught up afterwards', () => {
    const entity = { x: 0 };
    const t = new Transition(entity);
    t.start((e, dir) => void (e.x += dir), null, 1, 10);
    time += 500;
    t.hold();
    t.step();
    assert.equal(entity.x, 0);
    time += 100;
    t.step();
    assert.ok(entity.x > 0 && entity.x <= 10, 'moved ' + entity.x + ' pixels');
});
