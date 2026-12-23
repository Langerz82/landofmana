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
// onVersion/onSyncTime/onWorldReady/onError). Applied onto UserClient.prototype via
// installUserClientCallbacks(...) call in userclient.js; not a standalone class. Same split
// pattern used for gameclient/gameclient.js -> gameclient/gameclientcallbacks.js.
import config from '../config.js';
import { app, game } from '../context.js';
import Types from '../../shared/js/gametypes.js';
import Utils from '../utils.js';
import log from '../log.js';

/* global localforage */

export function installUserClientCallbacks(proto) {
    proto.onPlayerSummary = function (data) {
        const user = this.user;

        user.setPlayerSummary(data);

        const count = user.playerSum.length;
        for (let i = 0; i < count; ++i) {
            const ps = user.playerSum[i];
            const option = ps.name + ' Lv' + Types.getLevel(ps.exp);

            const o = new Option(option, i);
            this.jqPlayerSelect.append(o);
        }

        app.loggedIn = true;
        app.loadWindow('user_window', 'player_window');
        this.jqPlayerSelect.focus();

        if (count > 0) {
            // NOTE: this targets the specific <option> just appended above, so it can't
            // be hoisted to a constructor-cached selector - the value (and thus the
            // element it matches) changes on every call.
            const jqSelectedOption = this.jqPlayerSelect.find(
                'option[value="' + (count - 1) + '"]'
            );
            jqSelectedOption.attr('selected', true);
            app.showPlayerLoad();
            // Select the character last played on this device, if it's still there
            // (appvalidation.js tryPlayerAction saves it).
            const jqSelect = this.jqPlayerSelect;
            localforage.getItem('last_player_' + user.username).then(function (last) {
                if (!last) return;
                for (let i = 0; i < count; ++i) {
                    if (user.playerSum[i].name === last) {
                        jqSelect.val(String(i));
                        break;
                    }
                }
            }).catch(function () {});
        }

        if (count === 0) {
            app.showPlayerCreate();
        } else {
            this.jqPlayerCreateForm.hide();
            app.updatePlayerCreateButton();
        }
    };

    proto.onWorlds = function (data) {
        // Hide the World row when there's only one world to choose (menu.css one-world).
        app.jqPlayerWindow.toggleClass('one-world', data.length <= 4);
        // FIX: world/server list entries were string-concatenated into <option> HTML
        // with no escaping and an unquoted value attribute, unlike every other
        // server-controlled string in this file (onError/onVersion already use
        // Utils.escapeHtml). Escaped all four fields, quoted the value attribute, and
        // closed the previously-unterminated </option tag.
        for (let i = 0; i < data.length; i += 4) {
            this.jqPlayerServer.append(
                '<option value="' +
                    Utils.escapeHtml(data[i]) +
                    '">' +
                    Utils.escapeHtml(data[i + 1]) +
                    ' ' +
                    Utils.escapeHtml(data[i + 2]) +
                    '/' +
                    Utils.escapeHtml(data[i + 3]) +
                    '</option>'
            );
        }
    };

    proto.onVersion = function (data) {
        this.versionChecked = true;
        const version = Number(data[0]);
        const hash = data[1];
        app.hashChallenge = hash;
        log.info('onVersion: hash=' + hash);

        const local_version = Number(config.build.version);
        log.info('config.build.version=' + local_version);
        if (version !== local_version) {
            this.jqContainer.addClass('error');
            let errmsg =
                'Please download the new version of Land Of Mana.<br/>';

            const updatePage = config.updatePage();
            if (!game.isDesktop && updatePage) {
                errmsg +=
                    '<br/>For mobile see: <a href="' +
                    updatePage +
                    '" target="_self">UPDATE LINK</a> or search Google play for "Land of Mana".';
            } else {
                errmsg +=
                    '<br/>For most browsers press Ctrl+F5 to reload the game cache files.';
            }
            game.clienterror_callback(errmsg);
            if (!game.isDesktop && updatePage)
                window.location.replace(updatePage);
            return;
        }
        app.onUserReady();
    };

    proto.onSyncTime = function (data) {
        // FIX: called bare `setWorldTime` (undefined/ReferenceError) instead of `Utils.setWorldTime`, unlike the identical handler in gameclient.js
        Utils.setWorldTime(Number(data[0]), Number(data[1]));
    };

    proto.onWorldReady = function (data) {
        // FIX: this deliberately closes the login/lobby-server connection as
        // part of the normal handoff to the gameserver (the player is done
        // with the userserver at this point) - that's expected, not a
        // failure. userclient.js's 'disconnect' socket handler used to be
        // dead (see its own FIX comment), so this never showed anything; now
        // that it's wired up to actually report disconnects, it needs to be
        // told this one is intentional so it doesn't show a spurious
        // "connection lost" error during a completely normal transition.
        this.intentionalDisconnect = true;
        this.connection.disconnect();
        game.onWorldReady(data);
    };

    // UC_USER_INFO [email, isGuest]: the logged-in account's saved e-mail, sent with the
    // player list - shown in the settings window (app/appui.js showSettingsWindow) - and
    // whether it's a guest account (SAVE ACCOUNT instead of SETTINGS, appui.js
    // updateGuestUi).
    // data[2]: gems for each friend who joins from an invite (invite window text).
    proto.onUserInfo = function (data) {
        app.userEmail = data[0] ? String(data[0]) : '';
        app.isGuest = Number(data[1]) === 1;
        if (data.length > 2 && Number(data[2]) >= 0) app.inviteRewardGems = Number(data[2]);
        // A real account is logged in on this device: an invite code from a link has
        // been sent with it (CREATE ACCOUNT) or isn't needed. Guests keep it for SAVE
        // ACCOUNT.
        if (!app.isGuest && app.inviteCode) app.forgetInviteCode();
        // "Remember me" was ticked on the login / create-account window: ask for a
        // remember-me token so CONTINUE works next time ('logintoken' in app.js).
        if (!app.isGuest && app.wantLoginToken) {
            app.wantLoginToken = false;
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
                app.addValidationError(
                    null,
                    'Your username was changed. Please type your password to log in.'
                );
            }
            return;
        }

        switch (error) {
            case 'full':
            case 'noserver':
            case 'invalidlogin':
            case 'userexists':
            case 'playerexists':
            case 'loggedin':
            case 'invalidusername':
            case 'ban':
            case 'passwordChanged':
            // Form errors from the create-account / change-password windows - the
            // connection stays open, so they're shown on the form, not the error window.
            case 'invalidemail':
            case 'passwordfail':
            // Forgot-password window.
            case 'passwordreset':
            case 'resetwait':
            case 'mailunavailable':
            // Settings window (e-mail, delete account).
            case 'emailupdated':
            case 'emailfail':
            case 'removed_user_ok':
            case 'removed_user_fail':
            // PLAY AS GUEST / SAVE ACCOUNT.
            case 'guestlimit':
            case 'guestupgraded':
            case 'upgradefail':
            // Invite window.
            case 'invitesent':
            case 'invitelimit':
            case 'inviteguest':
            case 'inviteself':
            case 'invitefail':
            // CONTINUE (remember-me token).
            case 'invalidtoken':
            case 'logintoken':
                app.info_callback(data);
                return;
            // FIX: removed duplicate unreachable 'timeout' case (referenced undefined `self`); merged its isTimeout logic here using `this`
            case 'timeout':
                app.info_callback(data);
                this.isTimeout = true;
                return;
        }
        this._onError(data);
    };
}
