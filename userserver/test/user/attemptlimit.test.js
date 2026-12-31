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

// How often something may be done (shared/server/attemptlimit.js).

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import AttemptLimit from '../../../shared/server/attemptlimit.js';

const at = (ms) => mock.method(Date, 'now', () => ms);

test('take() is refused once the limit is reached, until the oldest is too old', (t) => {
    t.after(() => mock.restoreAll());
    const limit = new AttemptLimit(2, 1000);
    at(0);
    assert.ok(limit.take('a'));
    at(600);
    assert.ok(limit.take('a'));
    assert.equal(limit.take('a'), null);
    assert.ok(limit.take('b'), 'somebody else has their own');
    at(1000);
    assert.ok(limit.take('a'), 'the first is out of the window');
    assert.equal(limit.take('a'), null, 'the second is not');
});

test('one given back can be taken again, and giving back twice or none does nothing', () => {
    const limit = new AttemptLimit(1, 1000);
    const place = limit.take('a');
    limit.giveBack(place);
    limit.giveBack(place);
    limit.giveBack(null);
    assert.ok(limit.take('a'));
    assert.equal(limit.take('a'), null);
});

test('add() counts past the limit without keeping them all; clear() starts again', () => {
    const limit = new AttemptLimit(3, 60000);
    for (let i = 0; i < 100; i++) limit.add('a');
    assert.ok(limit.isReached('a'));
    assert.equal(limit.times.get('a').length, 3);
    limit.clear('a');
    assert.ok(!limit.isReached('a'));
});

test('the limit can be a setting that changes, and keyOf says who counts as the same', () => {
    let most = 1;
    const limit = new AttemptLimit(() => most, 60000, (who) => who.toLowerCase());
    assert.ok(limit.take('A'));
    assert.equal(limit.take('a'), null);
    most = 2;
    assert.ok(limit.take('a'));
    most = 0;
    assert.equal(limit.take('z'), null);
});
