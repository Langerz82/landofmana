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
import '../helpers/browser.js';

await import('../../js/home.js');
const { default: lang } = await import('../../js/data/langdata.js');
const { passwordProblem, playerNameProblem, usernameProblem } = await import('../../js/app/forms.js');

const check = (problem, cases) => {
    for (const [value, expected] of cases) {
        assert.equal(problem(value), expected, JSON.stringify(value));
        if (expected) assert.ok(lang.data[expected], expected + ' is in lang.json');
    }
};

test('usernames: 2 to 16 letters and digits', () => {
    check(usernameProblem, [
        ['bob', null],
        ['a1', null],
        ['a'.repeat(16), null],
        ['', 'USERNAME_REQUIRED'],
        ['b', 'USERNAME_LENGTH'],
        ['a'.repeat(17), 'USERNAME_LENGTH'],
        ['bob!', 'USERNAME_ALPHANUMERIC'],
        ['<b>x', 'USERNAME_ALPHANUMERIC']
    ]);
});

test('character names: the same rules, their own texts', () => {
    check(playerNameProblem, [
        ['Zed', null],
        ['', 'PLAYERNAME_REQUIRED'],
        ['Z', 'PLAYERNAME_LENGTH'],
        ['Z ed', 'PLAYERNAME_ALPHANUMERIC']
    ]);
});

test('passwords: 6 to 32 letters, digits and the usual symbols', () => {
    check(passwordProblem, [
        ['secret1', null],
        ['a b@!#$^%&*()+=-[]\\\';./{}|":<>?', null],
        ['abc', 'PASSWORD_LENGTH'],
        ['a'.repeat(33), 'PASSWORD_LENGTH'],
        ['s\u00e9cret1', 'PASSWORD_CHARS']
    ]);
});
