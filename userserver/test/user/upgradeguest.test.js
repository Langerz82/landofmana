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
import CryptoJS from 'crypto-js';
import { Types } from '../../js/core/common.js';
import { setDatabase, setMainConfig, users } from '../../js/core/context.js';
import DatabaseLogic from '../../js/database/databaselogic.js';
import User from '../../js/user/user.js';

const UM = Types.UserMessages;
const CHALLENGE = 'challenge';
const password = () =>
    Buffer.from(
        CryptoJS.AES.encrypt(JSON.stringify('a'.repeat(40)), CHALLENGE).toString()
    ).toString('base64');

// A logged-in guest on a stand-in connection; the name "taken" is in use.
// Returns the user and next(), which resolves with the next message sent.
function setup(t) {
    for (const level of ['info', 'warn', 'error']) t.mock.method(console, level, () => {});
    setMainConfig({ max_username_attempts: 5 });
    const logic = new DatabaseLogic({
        setHas: (c, id, name, cb) => setImmediate(cb, null, name === 'taken'),
        setMembers: (c, id, cb) => setImmediate(cb, null, ['taken']),
        setAdd: (c, id, name, cb) => setImmediate(cb, null, 1),
        setRemove: (c, id, name, cb) => setImmediate(cb, null, 1),
        rename: (c, from, to, cb) => setImmediate(cb, null, true),
        batch: (calls, cb) => cb && setImmediate(cb, null, []),
        getField: (c, id, field, cb) => setImmediate(cb, null, null),
        getFields: (c, id, fields, cb) => setImmediate(cb, null, fields.map(() => null)),
        setFields: (c, id, values, cb) => cb && setImmediate(cb, null, 0)
    });
    setDatabase(logic);
    let got;
    const user = new User({ hash: CHALLENGE, listen() {}, close() {}, send: (m) => got(m) });
    Object.assign(user, { name: 'guestabcd1234', isGuest: true, loadedUser: true, hasLoggedIn: true });
    users.set(user.name, user);
    t.after(() => users.clear());
    const upgrade = (name) =>
        new Promise((resolve, reject) => {
            got = resolve;
            setTimeout(() => reject(new Error('no answer for ' + name)), 2000).unref();
            user.handleUpgradeGuest([name, password(), '', '']);
        });
    return { user, upgrade };
}

test('SAVE ACCOUNT can be tried again after a taken name', { timeout: 10000 }, async (t) => {
    const { user, upgrade } = setup(t);
    // Keeps the event loop alive while an answer is waited for.
    const alive = setInterval(() => {}, 100);
    t.after(() => clearInterval(alive));
    assert.deepEqual(await upgrade('taken'), [UM.UC_ERROR, 'userexists', 4]);
    assert.deepEqual(await upgrade('taken'), [UM.UC_ERROR, 'userexists', 3]);
    assert.deepEqual(await upgrade('bob'), [UM.UC_ERROR, 'guestupgraded', 'bob']);
    assert.equal(user.name, 'bob');
    assert.equal(user.isGuest, false);
});
