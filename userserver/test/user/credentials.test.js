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
import bcrypt from 'bcrypt';
import CryptoJS from 'crypto-js';
import { NO_ACCOUNT, verifyCredential } from '../../js/user/credentials.js';
import { SessionState, canMove } from '../../js/user/sessionstate.js';

const KEY = 'challenge';
const HOUR = 3600 * 1000;
const typed = (password, more) => ({
    method: 'password', hash: CryptoJS.AES.encrypt(JSON.stringify(password), KEY).toString(), legacyHashes: null, ...more
});
const stored = (password) => bcrypt.hashSync(password, 4);
const status = async (...args) => (await verifyCredential(...args, KEY)).status;

test('a right password changes nothing on an ordinary account', async () => {
    const account = { hash: stored('secret') };
    assert.deepEqual(await verifyCredential(account, typed('secret'), KEY), {
        status: 'right', newHash: null, clear: [], wasReset: false
    });
    assert.equal(await status(account, typed('other')), 'wrong');
    assert.equal(await status(account, typed('secret', { hash: 'rubbish' })), 'wrong');
    assert.equal(await status(NO_ACCOUNT, typed('secret')), 'wrong');
});

test('a pending reset: used, cancelled, expired', async () => {
    const account = { hash: stored('old'), resetHash: stored('mailed'), resetExpires: String(Date.now() + HOUR) };
    const used = await verifyCredential(account, typed('mailed'), KEY);
    assert.deepEqual([used.newHash, used.wasReset], [account.resetHash, true]);
    for (const credential of [typed('old'), { method: 'token' }]) {
        const kept = await verifyCredential(account, credential, KEY);
        assert.deepEqual([kept.newHash, kept.wasReset, kept.clear], [null, false, ['resetHash', 'resetExpires']]);
    }
    assert.equal(await status({ ...account, resetExpires: String(Date.now() - 1) }, typed('mailed')), 'wrong');
});

test('a connection cannot do two things at once', () => {
    const S = SessionState;
    assert.ok(canMove(S.CHOOSING, S.UPGRADING));
    for (const [from, to] of [
        [S.LOGIN_SCREEN, S.CHOOSING], [S.CHOOSING, S.AUTHENTICATING], [S.UPGRADING, S.ENTERING],
        [S.ENTERING, S.UPGRADING], [S.CREATING, S.REMOVING], [S.REMOVING, S.CHOOSING]
    ])
        assert.equal(canMove(from, to), false, from + ' -> ' + to);
});
