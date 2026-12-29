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

// Incoming message validation (net/format.js): every packet from a game
// client is checked against its message type's shape before it is handled.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../js/net/format.js';
import { Types } from '../../js/core/common.js';

const M = Types.Messages;
const now = () => Date.now();

const cases = {
    CW_MOVE: {
        valid: [[now(), 5, 1, 2, 100, 200]],
        invalid: [
            [now(), 5, 1, 2, 100], // too short
            [now(), 5, 1, 2, 100, 200, 1], // too long
            [now(), 5, 3, 2, 100, 200], // move type out of range
            [now(), 5, 1, 2, NaN, 200],
            [now(), 5.5, 1, 2, 100, 200], // fractional entity id
            [now(), '5', 1, 2, 100, 200], // string for a number
            [0, 5, 1, 2, 100, 200] // timestamp far from server time
        ]
    },
    CW_MOVEPATH: {
        valid: [[now(), 5, 1, 0, [[16, 16], [16, 48]]]],
        invalid: [
            [now(), 5, 1, 0, [[16, 16]]], // a path needs 2+ waypoints
            [now(), 5, 1, 0, [[16, 16], [16]]], // waypoint is not [x, y]
            [now(), 5, 1, 0, Array(17).fill([16, 16])] // too many waypoints
        ]
    },
    CW_CHAT: {
        // too long is cut to length, and empty ignored, by the handler
        valid: [['hello'], [''], ['x'.repeat(300)]],
        invalid: [[42], ['hi', 'extra'], ['x'.repeat(5000)]]
    },
    CW_LOGIN_PLAYER: {
        valid: [['Bob', 'a'.repeat(64)]],
        invalid: [['B', 'hash'], ['x'.repeat(17), 'hash'], [null, 'hash']]
    },
    CW_ATTACK: {
        valid: [[now(), 7, 0, -1]],
        invalid: [[now(), 7, 0, -2], [now(), 7, 9, 0]]
    },
    CW_REQUEST: {
        valid: [[0], [5]],
        invalid: [[6], [-1], ['3']]
    },
    CW_CONFIG: {
        valid: [[[['screenWidth', 1920], ['name', 'x']]], [[]]],
        invalid: [[[['screenWidth']]], [Array(11).fill(['k', 1])]]
    }
};

for (const [name, { valid, invalid }] of Object.entries(cases)) {
    test(name + ': accepts well-formed packets', () => {
        for (const args of valid) assert.equal(check([M[name], ...args]), true, JSON.stringify(args));
    });
    test(name + ': rejects malformed packets', () => {
        for (const args of invalid) assert.equal(check([M[name], ...args]), false, JSON.stringify(args));
    });
}

test('an unknown message type is rejected', () => {
    assert.equal(check([999999, 1, 2]), false);
});

test('check() does not change the array it is given', () => {
    const msg = [M.CW_CHAT, 'hello'];
    check(msg);
    assert.deepEqual(msg, [M.CW_CHAT, 'hello']);
});
