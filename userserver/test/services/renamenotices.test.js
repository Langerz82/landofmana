// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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
import { createRequire } from 'node:module';
import { setDatabase, setMainConfig } from '../../js/core/context.js';
import { withDefaults } from '../../js/app/config.js';
import { sendRenameEmails } from '../../js/services/renamenotices.js';

// (the same copy as mailer.js has)
const nodemailer = createRequire(import.meta.url)('nodemailer');

test('the e-mail about a changed username links to the page set in client_url', async (t) => {
    t.mock.method(console, 'info', () => {});
    const sent = [];
    t.mock.method(nodemailer, 'createTransport', () => ({
        sendMail: (mail, done) => {
            sent.push(mail);
            done(null, {});
        }
    }));
    const queue = ['bob'];
    setDatabase({
        loadRenameEmailQueue: async () => [...queue],
        loadUserEmailAndNotices: async () => ({ email: 'bob@example.com', notices: [] }),
        removeFromRenameEmailQueue: async () => void queue.pop()
    });
    setMainConfig(withDefaults({
        port: 1, smtp_host: 'smtp.example.com', mail_from: 'a@example.com', client_url: 'https://example.com/game/'
    }));
    await sendRenameEmails();
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /^Play: https:\/\/example\.com\/game\/$/m);
    assert.match(sent[0].text, /Your username is now: bob/);
    assert.deepEqual(queue, []);
});
