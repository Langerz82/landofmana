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

// The appearance table (js/data/appearancedata.js) and the looks bit string
// that carries an account's owned looks to and from the userserver.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import AppearanceData from '../../js/data/appearancedata.js';
import protocol from '../../js/net/protocol.js';
import Utils from '../../shared/server/serverutils.js';

const count = AppearanceData.Data.length;

test('appearance.json stays within the shared playerLooksTotal limit', () => {
    assert.ok(count > 0);
    assert.ok(
        count <= protocol.LIMITS.playerLooksTotal,
        count + ' appearance items, but LIMITS.playerLooksTotal is ' +
            protocol.LIMITS.playerLooksTotal + ' (shared/server/protocol/worlduser.js): raise it'
    );
});

test('owning every look still fits the looks field the userserver accepts', () => {
    const all = Utils.BinArrayToBase64(new Uint8Array(count).fill(1));
    assert.ok(all.length <= protocol.LIMITS.playerLooksMax);
});

test('the starter looks are real appearance items', () => {
    for (const index of AppearanceData.STARTER_LOOKS) assert.ok(index >= 0 && index < count);
});

test('a short or empty looks string is padded to the full table', () => {
    const none = Utils.Base64ToBinArray('', count);
    assert.equal(none.length, count);
    assert.ok(none.every((b) => b === 0));
    const bits = new Uint8Array(51);
    bits[50] = 1;
    const padded = Utils.Base64ToBinArray(Utils.BinArrayToBase64(bits), count);
    assert.equal(padded.length, count);
    assert.equal(padded[50], 1);
    assert.equal(padded.reduce((a, b) => a + b, 0), 1);
});
