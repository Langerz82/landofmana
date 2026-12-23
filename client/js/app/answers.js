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

// What the user server's answers (UC_ERROR: errors, but also some good news)
// do on the account screens, by code. data is [code, ...]. To add one, add it
// here; a code that isn't listed gets the error window (userclientcallbacks.js
// onError).
import { clearErrorsOnEdit } from './forms.js';

// An error under the open form, from a shared/data/lang.json key.
const say = (key) => (app) => app.showError(key);
// The same, and the server closes the connection right after it.
const close = (key) => (app) => app.closedBecause(key);

const ANSWERS = new Map([
    // logging in
    ['invalidlogin', wrongLogin],
    ['invalidtoken', (app) => app.login.fail(app.login.jqPassword, 'LOGIN_AGAIN')],
    ['logintoken', (app, [, token]) => app.user && app.login.saveToken(app.user.username, String(token))],
    ['loggedin', close('USER_ALREADY_LOGGEDIN')],
    ['ban', close('USER_BANNED')],
    ['full', close('SERVERS_FULL')],
    ['noserver', close('NOSERVER')],
    [
        'timeout',
        (app) => {
            app.showError('TIMEOUT_CONNECT');
            app.userclient.isTimeout = true;
        }
    ],

    // creating an account
    ['userexists', (app, [, triesLeft]) => app.register.nameTaken(triesLeft)],
    ['invalidusername', badUsername],
    ['accountlimit', say('ACCOUNT_LIMIT')],

    // guests (their login's answers: loginscreen.js guestAnswered)
    [
        'guestlimit',
        (app) => {
            app.login.setGuest(null); // the made-up name was never used
            app.showError('GUEST_LIMIT');
        }
    ],
    ['guestupgraded', (app, [, username]) => app.register.guestSaved(String(username))],
    ['upgradefail', say('GUEST_UPGRADE_FAILED')],

    // forgot password
    ['passwordreset', (app) => app.forgot.sent()],
    ['resetwait', say('PASSWORD_RESET_WAIT')],
    ['mailunavailable', say('MAIL_UNAVAILABLE')],

    // characters
    ['playerexists', (app) => app.characters.nameRefused('PLAYERNAME_TAKEN', true)],
    ['invalidname', (app) => app.characters.nameRefused('PLAYERNAME_ALPHANUMERIC', false)],
    [
        'maxplayers',
        (app) => {
            // Not in lang.json, which is part of the shared hash the game server checks.
            app.showFormError(null, 'This account has as many characters as it can have.');
            app.characters.ready();
        }
    ],

    // account settings
    ['emailupdated', (app) => app.settings.emailSaved()],
    ['emailfail', (app) => app.settings.answered('EMAIL_UPDATE_FAILED', app.settings.jqEmail)],
    ['passwordChanged', (app) => app.settings.passwordSaved()],
    ['passwordfail', (app) => app.settings.answered('PASSWORD_CHANGE_FAILED', app.settings.jqPassword)],
    ['invalidemail', badEmail],
    [
        'removed_user_ok',
        (app) => {
            app.userclient.disconnectReason = app.text('USER_REMOVED');
            app.login.forgetSavedLogin(true);
        }
    ],
    ['removed_user_fail', (app) => (app.userclient.disconnectReason = app.text('USER_REMOVE_FAILED'))],

    // inviting a friend
    [
        'invitesent',
        (app, [, code, link, left, mailed]) =>
            app.invite.sent(String(code), String(link), String(left), Number(mailed) === 1)
    ],
    ['invitelimit', (app, [, minutes]) => app.invite.failed('INVITE_LIMIT', [String(minutes)])],
    ['inviteguest', (app) => app.invite.failed('INVITE_GUEST')],
    ['invitefail', (app) => app.invite.failed('INVITE_FAILED')],
    ['inviteself', (app) => app.invite.badEmail('INVITE_SELF')],

    // The user server couldn't read or write its database.
    [
        'servererror',
        (app) => {
            app.showError('SERVER_ERROR');
            app.login.ready();
            app.characters.ready();
        }
    ]
]);

export default ANSWERS;

// triesLeft: 0 when the server has closed the connection. Missing when there's
// no such account - the server doesn't say so, to not give away which exist.
function wrongLogin(app, [, triesLeft]) {
    if (typeof triesLeft !== 'number') app.showError('LOGIN_INVALID');
    else if (triesLeft > 0) app.showError('LOGIN_INVALID_TRIES', [triesLeft, triesLeft === 1 ? '' : 's']);
    else app.closedBecause('LOGIN_LOCKED_OUT');
    clearErrorsOnEdit(app.accountFields());
}

function badUsername(app) {
    const form = [app.register, app.forgot].find((screen) => screen.isOpen());
    app.login.fail(form ? form.jqName : null, 'USERNAME_INVALID_CHARS');
}

// Several forms have an e-mail; the open one was refused.
function badEmail(app) {
    if (app.settings.isOpen()) app.settings.answered('EMAIL_INVALID', app.settings.jqEmail);
    else if (app.invite.isOpen()) app.invite.badEmail('EMAIL_INVALID');
    else if (app.forgot.isOpen()) app.forgot.fail(app.forgot.jqEmail, 'EMAIL_REQUIRED');
    else app.register.fail(app.register.jqEmail, 'EMAIL_INVALID');
}
