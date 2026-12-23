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

// Mixin extracted from userclient.js: outbound sendXxx() message builders (each just packs
// args into a Types.UserMessages.* packet and calls sendMessage()). Applied onto
// UserClient.prototype via installUserClientSend(...) call in userclient.js; not a standalone
// class. Same split pattern used for gameclient/gameclient.js -> gameclient/gameclientsend.js.

import Types from '../../shared/js/gametypes.js';

export function installUserClientSend(proto) {
    proto.sendUserConnected = function () {
        this.sendMessage([Types.UserMessages.CU_CONNECT_USER]);
    };

    // legacyHashes (optional): the password hashed with the account's old
    // name(s), after the server answered 'legacyname' (userclientcallbacks.js).
    proto.sendLoginUser = function (user, legacyHashes) {
        const msg = [Types.UserMessages.CU_LOGIN_USER, user.username, user.hash];
        if (legacyHashes && legacyHashes.length > 0) msg.push(legacyHashes);
        this.sendMessage(msg);
    };

    // CONTINUE on the continue window: log in with the remember-me token saved on
    // this device instead of the password (answered like a login, or 'invalidtoken').
    proto.sendLoginToken = function (username, token) {
        this.sendMessage([Types.UserMessages.CU_LOGIN_TOKEN, username, token]);
    };

    // Once logged in with "Remember me" ticked: ask for a remember-me token
    // (answered 'logintoken' [token]).
    proto.sendMakeLoginToken = function () {
        this.sendMessage([Types.UserMessages.CU_MAKE_LOGIN_TOKEN]);
    };

    // 3rd field: the optional e-mail from the create-account window ('' = none);
    // 4th: the optional invite code ('' = none, userserver/js/invites.js).
    proto.sendCreateUser = function (user) {
        this.sendMessage([
            Types.UserMessages.CU_CREATE_USER,
            user.username,
            user.hash,
            user.email || '',
            user.inviteCode || ''
        ]);
    };

    // PLAY NOW (app/screens/loginscreen.js playAsGuest): the made-up guest username and
    // the hash of its random password, made like a login's.
    proto.sendCreateGuest = function (user) {
        this.sendMessage([
            Types.UserMessages.CU_CREATE_GUEST,
            user.username,
            user.hash
        ]);
    };

    // SAVE ACCOUNT window, once logged in to a guest account: the chosen username,
    // the new password's hash (made with that username) and the optional e-mail.
    // inviteCode: the invite this guest arrived with ('' = none) - the inviter is
    // rewarded now that it's a real account.
    proto.sendUpgradeGuest = function (username, hash, email, inviteCode) {
        this.sendMessage([
            Types.UserMessages.CU_UPGRADE_GUEST,
            username,
            hash,
            email || '',
            inviteCode || ''
        ]);
    };

    // Invite window, once logged in (non-guest): the friend's e-mail ('' = just
    // make a link). Answered 'invitesent' [code, link, left, mailed] etc.
    proto.sendInvite = function (email) {
        this.sendMessage([Types.UserMessages.CU_SEND_INVITE, email || '']);
    };

    // Settings window SAVE, once logged in: the new password's hash, made like a
    // login's (see app/screens/settingsscreen.js save).
    proto.sendChangePassword = function (newHash) {
        this.sendMessage([Types.UserMessages.CU_CHANGE_PASSWORD, newHash]);
    };

    // Forgot-password window, before logging in.
    proto.sendForgotPassword = function (username, email) {
        this.sendMessage([Types.UserMessages.CU_FORGOT_PASSWORD, username, email]);
    };

    // Settings window, once logged in: the account's e-mail ('' removes it).
    proto.sendUpdateEmail = function (email) {
        this.sendMessage([Types.UserMessages.CU_UPDATE_EMAIL, email]);
    };

    proto.sendRemoveUser = function (user) {
        this.sendMessage([
            Types.UserMessages.CU_REMOVE_USER,
            user.username,
            user.hash
        ]);
    };

    proto.sendLoginPlayer = function (worldIndex, playerIndex) {
        this.sendMessage([
            Types.UserMessages.CU_LOGIN_PLAYER,
            worldIndex,
            playerIndex
        ]);
    };

    proto.sendCreatePlayer = function (worldIndex, playerName) {
        this.sendMessage([
            Types.UserMessages.CU_CREATE_PLAYER,
            worldIndex,
            playerName
        ]);
    };
}
