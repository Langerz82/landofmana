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
// A refused message says which field was wrong, and why.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../js/net/format.js';
import protocol from '../../js/net/protocol.js';
import { Types } from '../../js/core/common.js';
import { makeWorld } from '../helpers/gameworld.js';

test('a time too far in the future', (t) => {
    const logged = [];
    for (const level of ['info', 'warn', 'error', 'log']) t.mock.method(console, level, (...a) => logged.push(a.join(' ')));
    const time = Date.now() + 2 * 24 * 60 * 60 * 1000;
    assert.ok(!check([Types.Messages.BI_SYNCTIME, time]));
    assert.match(logged.join('\n'), new RegExp('timestamp ' + time + ' too far in the future'));
});

test('a save with too many shortcuts', (t) => {
    const { sent, join } = makeWorld(t);
    join('Hero').save(true);
    const save = sent.filter((m) => m[0] === Types.UserMessages.WU_SAVE_PLAYER_DATA).at(-1);
    const max = protocol.LIMITS.shortcutIndexMax;
    save[2][1].shortcuts = Object.fromEntries(Array.from({ length: max + 1 }, (_, i) => [i, [0, 1, 1]]));
    assert.match(protocol.check(save).reason, new RegExp('too many keys: ' + (max + 1) + ' > ' + max));
});
