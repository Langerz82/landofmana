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

// Mixin extracted from userclient.js: inbound message handlers (onPlayerSummary/onWorlds/
// onVersion/onWorldReady/onError; usermessages.js says which message each is for). Applied onto UserClient.prototype via
// installUserClientCallbacks(...) call in userclient.js; not a standalone class.
import ANSWERS from '../app/answers.js';
import checkVersion from '../net/version.js';
import { app, game } from '../context.js';
import log from '../log.js';

export function installUserClientCallbacks(proto) {
    proto.onPlayerSummary = function (data) {
        this.user.setPlayerSummary(data);
        app.loggedIn = true;
        app.characters.fill(this.user);
    };

    proto.onWorlds = function (data) {
        app.characters.fillWorlds(data);
    };

    proto.onVersion = function (data) {
        app.hashChallenge = data[1];
        log.info('onVersion: hash=' + data[1]);
        if (checkVersion(data[0])) app.onUserReady();
    };

    proto.onWorldReady = function (data) {
        // The user server is done with us: the game server takes over.
        this.close();
        game.onWorldReady(data);
    };

    // UC_USER_INFO [email, isGuest]: the logged-in account's saved e-mail, sent with the
    // player list - shown in the settings window (app/screens/settingsscreen.js) - and
    // whether it's a guest account (SAVE ACCOUNT instead of SETTINGS, characterscreen.js).
    // data[2]: gems for each friend who joins from an invite (invite window text).
    proto.onUserInfo = function (data) {
        app.settings.savedEmail = data[0] ? String(data[0]) : '';
        app.isGuest = Number(data[1]) === 1;
        if (data.length > 2 && Number(data[2]) >= 0) app.invite.rewardGems = Number(data[2]);
        // A real account is logged in on this device: an invite code from a link has
        // been sent with it (CREATE ACCOUNT) or isn't needed. Guests keep it for SAVE
        // ACCOUNT.
        if (!app.isGuest && app.register.inviteCode) app.register.forgetInviteCode();
        // "Remember me" was ticked on the login / create-account window: ask for a
        // remember-me token so CONTINUE works next time ('logintoken', app/answers.js).
        if (!app.isGuest && app.login.wantToken) {
            app.login.wantToken = false;
            this.sendMakeLoginToken();
        }
    };

    // One-time account notices after login (e.g. "your username has been
    // changed"): shown in #account_notice until OK is pressed. Text only --
    // the old names in them are exactly the kind that weren't safe.
    proto.onNotice = function (data) {
        const box = $('#account_notice');
        const text = $('#account_notice_text').empty();
        data.forEach(function (line) {
            text.append($('<p>').text(String(line)));
        });
        box.prop('hidden', false);
        $('#account_notice_ok')
            .off('click')
            .on('click', function () {
                box.prop('hidden', true);
            });
    };

    proto.onError = function (data) {
        const error = data[0];

        // This account was renamed by the server's name cleanup and its
        // password was hashed with the old name (data[1..]): log in again
        // with the password also hashed with those names. The server then
        // re-saves it for the new name (userserver/js/user.js checkUser).
        if (error === 'legacyname') {
            const user = this.user;
            const hashes = user
                ? data.slice(1, 3).map(function (n) {
                      return user.legacyHash(n);
                  })
                : [];
            if (user && hashes.length > 0 && hashes.every(Boolean)) {
                this.sendLoginUser(user, hashes);
            } else {
                // A saved login has no password to re-hash.
                app.showFormError(
                    null,
                    'Your username was changed. Please type your password to log in.'
                );
            }
            return;
        }

        if (ANSWERS.has(error)) app.answered(data);
        else this.showError(error);
    };
}
