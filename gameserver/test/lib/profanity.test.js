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

// The chat and name filter (shared/server/profanity.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { censor, containsProfanity, isProfaneName } from '../../shared/server/profanity.js';

test('bad words are masked, the rest of the text is left as typed', () => {
    assert.equal(censor('Well FUCK you'), 'Well **** you');
    assert.equal(censor('f.u.c.k and sh1t'), '******* and ****');
    assert.equal(censor('you motherfucker, ok'), 'you ************, ok');
    for (const fine of ['this hit was class', 'grape in Scunthorpe', '', 'x'])
        assert.equal(censor(fine), fine);
});

test('one odd letter does not turn the filter off', () => {
    // lower case, this one is two characters
    assert.equal(censor('\u0130 fuck you'), '\u0130 **** you');
    assert.equal(censor('fuck \u0130 shit \ufb01'), '**** \u0130 **** \ufb01');
    assert.equal(censor('sh\u0130t'), '****');
    assert.equal(censor('\u{1f600} fuck \u{1f600}'), '\u{1f600} **** \u{1f600}');
});

test('look-alike, full-width and unseen characters are seen through', () => {
    for (const word of ['fu\u0441k', 'f\u200buck', 'fu\u00adck', 'f\u0336u\u0336ck', '\uff46\uff55\uff43\uff4b'])
        assert.equal(censor('a ' + word + ' b'), 'a ' + '*'.repeat(word.length) + ' b', JSON.stringify(word));
});

test('ordinary text in other languages is left alone', () => {
    for (const fine of [
        '\u043f\u0440\u0438\u0432\u0435\u0442, \u043a\u0430\u043a \u0434\u0435\u043b\u0430?',
        '\u0441\u043e\u0441\u043a', // all look-alikes, but no Latin letter
        '\u03ba\u03b1\u03bb\u03b7\u03bc\u03ad\u03c1\u03b1', 'f\u00fcr dich, d\u00e9j\u00e0 vu', '\u3053\u3093\u306b\u3061\u306f'
    ]) assert.equal(censor(fine), fine);
});

test('names', () => {
    assert.ok(isProfaneName('xXfuckerXx'));
    assert.ok(!isProfaneName('Grapes'));
    assert.ok(containsProfanity('sh1t'));
    assert.ok(!containsProfanity('ship'));
});
