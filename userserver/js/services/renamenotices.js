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

// E-mails for accounts renamed by the startup name cleanup
// (database/redis/migrations/names.js sanitizeNames). Every account whose username
// changed is queued there; this sends its owner the new username -- with the
// same notices they'll see after their next login -- if the account has an
// e-mail address. An account without one just leaves the queue: the notice
// after login (which they can still reach by typing their old name, since the
// clients strip the disallowed characters as it's typed) is all they get.
//
// If e-mail isn't set up (smtp_host / mail_from in config.json) or sending
// fails, the account stays queued and is retried at the next start.


import { mailConfigured, sendMail } from './mailer.js';
import { DBLogic } from '../core/context.js';

const SUBJECT = 'Land of Mana: your username has changed';

function body(username, notices) {
    return (
        'Hello,\n\n' +
        'Land of Mana usernames and character names may now only use English letters and numbers, ' +
        'so we have updated your account:\n\n' +
        notices.map((n) => '  - ' + n).join('\n') +
        '\n\nYour username is now: ' + username +
        '\nYour password has not changed.\n\n' +
        'Play: https://www.landofmana.com/play/index.html\n\n' +
        'If you did not create this account, you can ignore this e-mail.\n'
    );
}

export function sendRenameEmails() {
    DBLogic.loadRenameEmailQueue((names) => {
        if (names.length === 0) return;
        const canSend = mailConfigured();
        if (!canSend)
            console.warn(
                'renamenotices: ' + names.length +
                    ' renamed account(s) waiting for an e-mail, but e-mail is not set up -- will retry at the next start.'
            );

        const next = (i) => {
            if (i >= names.length) return;
            const username = names[i];
            DBLogic.loadUserEmailAndNotices(username, (email, notices) => {
                if (!email) {
                    // Nothing to send to: the login notice will have to do.
                    DBLogic.removeFromRenameEmailQueue(username, () => next(i + 1));
                    return;
                }
                if (!canSend) {
                    next(i + 1);
                    return;
                }
                const lines = notices.length > 0 ? notices : ['Your username is now "' + username + '".'];
                sendMail(email, SUBJECT, body(username, lines), (ok) => {
                    if (ok) {
                        console.info('renamenotices: e-mailed the new username to ' + username);
                        DBLogic.removeFromRenameEmailQueue(username, () => next(i + 1));
                    } else {
                        next(i + 1); // stays queued
                    }
                });
            });
        };
        next(0);
    });
}

export default { sendRenameEmails };
