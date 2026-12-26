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

// One client connection to the userserver (a player at the login and
// character-select screens): its state, the packet check and dispatch, and
// sending. The handlers it dispatches to live beside it:
//   accounthandler.js  create account/guest, invites, password, e-mail, delete
//   loginhandler.js    password and token logins, the character list
//   playerhandler.js   create a character, enter a gameserver
//   crazygames.js      CrazyGames account login / linking
// and are copied onto User.prototype at the bottom of this file, so they're
// called as this.handleX(). What may happen when is in sessionstate.js.

import { checkWithReason, logRejectedPacket } from '../net/rejectlog.js';
import { Types } from '../core/common.js';
import { MainConfig, users } from '../core/context.js';
import { mixin } from '../core/mixin.js';
import { findReservation } from '../world/reservations.js';
import { SessionState, canMove, isLoggedIn, takesAccountActions } from './sessionstate.js';
import AccountHandler from './accounthandler.js';
import LoginHandler from './loginhandler.js';
import PlayerHandler from './playerhandler.js';
import CrazyGamesHandler from './crazygames.js';

const isDebug = () => !!(MainConfig && MainConfig.debug);

const USER_RATE_SOFT = 10;
const USER_RATE_HARD = 50;

const UM = Types.UserMessages;

// Accepted from anyone; each of them checks for itself that it isn't too late.
const LOGIN_HANDLERS = new Map([
    [UM.CU_CREATE_USER, 'handleCreateUser'],
    [UM.CU_LOGIN_USER, 'handleLoginUser'],
    [UM.CU_FORGOT_PASSWORD, 'handleForgotPassword'],
    [UM.CU_CREATE_GUEST, 'handleCreateGuest'],
    [UM.CU_LOGIN_TOKEN, 'handleLoginToken'],
    [UM.CU_LOGIN_CRAZYGAMES, 'handleLoginCrazyGames']
]);

// Accepted once logged in (takesAccountActions()).
const ACCOUNT_HANDLERS = new Map([
    [UM.CU_CREATE_PLAYER, 'handleCreatePlayer'],
    [UM.CU_LOGIN_PLAYER, 'handleLoginPlayer'],
    [UM.CU_REMOVE_USER, 'handleRemoveUser'],
    [UM.CU_CHANGE_PASSWORD, 'handleChangePassword'],
    [UM.CU_UPDATE_EMAIL, 'handleUpdateEmail'],
    [UM.CU_UPGRADE_GUEST, 'handleUpgradeGuest'],
    [UM.CU_SEND_INVITE, 'handleSendInvite'],
    [UM.CU_MAKE_LOGIN_TOKEN, 'handleMakeLoginToken'],
    [UM.CU_LINK_CRAZYGAMES, 'handleLinkCrazyGames']
]);

class User {
    constructor(connection) {
        this.connection = connection;
        // The key the client encrypts its password with.
        this.hashChallenge = connection.hash;
        connection.user = this;

        this.state = SessionState.LOGIN_SCREEN;

        // --- the account. Set from the packet as an attempt starts; it is only
        // this connection's account once logged in.
        this.name = '';
        // How it logged in: 'password', 'token' or 'crazygames'. See
        // requirePasswordSession().
        this.authMethod = null;
        this.loggedInDate = 0;
        this.email = '';
        this.isGuest = false; // PLAY AS GUEST, not saved yet
        this.isAdmin = false;
        this.notices = []; // shown once, after login
        this.gems = 0;
        // A base64 bit string, one bit per appearance item, owned by the
        // gameserver; passed through unread. '' = none yet.
        this.looks = '';

        // --- its characters: PlayerSummary objects, as listed to the client.
        this.players = [];
        // The character on its way into a world (world/playerloading.js).
        this.playerName = null;
        this.worldHandler = null;
        this.sessionHash = null;
        this.loginAttempt = null;
        this.createdPlayer = null; // a new one, until the gameserver has it

        // --- attempts left (max_password_attempts, max_username_attempts)
        this.passwordTries = 0;
        this.usernameTries = 0;
        this.accountPlace = null; // limits.js takeAccountPlace()

        // --- one at a time / once per connection
        this.changingPassword = false;
        this.lastPasswordChange = 0;
        this.invitePending = false;
        this.linkingCrazyGames = false;
        this.madeLoginToken = false;

        this._rateWindowStart = 0;
        this._rateCount = 0;

        this.listener = (message) => this._onMessage(message);
        this.connection.listen(this.listener);
    }

    _onMessage(message) {
        // Gone, or its place taken by a newer login (giveWay()).
        if (this.connection.isClosed) return;
        if (isDebug()) console.info('recv[0]=' + message);
        // SECURITY: several packets here start a bcrypt hash or a Redis write.
        if (!this._checkRate()) return;
        const action = parseInt(message[0]);
        if (!action) return;

        const formatResult = checkWithReason(message);
        if (!formatResult.ok) {
            // Full detail (the format error and the packet itself, as a
            // ready `replay <packet>` command) goes to reject.log, not
            // here -- see rejectlog.js. `message` is still the full
            // array, type/action at [0].
            logRejectedPacket(
                'source=user action=' + action + ' reason: ' + formatResult.reason,
                JSON.stringify(message)
            );
            console.info('user: rejected ' + action + ' packet -- see reject.log');
            this.connection.close('Invalid value ' + action + ' packet format');
            return;
        }
        message.shift();

        const login = LOGIN_HANDLERS.get(action);
        if (login) {
            this._run(login, message);
            return;
        }
        if (!takesAccountActions(this.state)) {
            console.info('user: ' + action + ' packet ignored while ' + this.state);
            return;
        }
        const handler = ACCOUNT_HANDLERS.get(action);
        if (handler) this._run(handler, message);
    }

    // The handlers answer the errors they expect; this is for the rest.
    async _run(handler, message) {
        try {
            await this[handler](message);
        } catch (err) {
            console.error('user: ' + handler + ': ' + ((err && err.stack) || err));
        }
    }

    // --- state (sessionstate.js)
    moveTo(state) {
        if (state === this.state) return;
        if (!canMove(this.state, state))
            throw new Error('user ' + this.name + ': cannot go from "' + this.state + '" to "' + state + '"');
        this.state = state;
    }

    get isLoggedIn() {
        return isLoggedIn(this.state);
    }

    // SECURITY: one login or new account at a time, and none once logged in:
    // they set this.name from the packet straight away, and every account action
    // trusts it.
    canStartAuth() {
        return this.state === SessionState.LOGIN_SCREEN;
    }

    // A login or new account that came to nothing.
    endAuthAttempt() {
        if (this.state === SessionState.AUTHENTICATING) this.moveTo(SessionState.LOGIN_SCREEN);
    }

    // A character didn't get into the world: another can be tried. (May come
    // late, when the client has already moved on to something else.)
    backToChoosing() {
        if (this.state === SessionState.CREATING || this.state === SessionState.ENTERING)
            this.moveTo(SessionState.CHOOSING);
    }

    // True while a character of this account is on its way into a world, or may
    // still enter one, with data loaded under the current account name -- the
    // account can't be renamed or deleted then: its bank would end up both on
    // the renamed account and with the character in game.
    isEnteringWorld() {
        return (
            this.state === SessionState.CREATING ||
            this.state === SessionState.ENTERING ||
            !!findReservation(this.name)
        );
    }

    // The same account logs in again, with its password or token checked, while
    // this connection sits at the character list: the new one takes its place
    // (its network may have dropped, which can take 45 seconds to notice).
    // Returns false while something that must not be cut short is running.
    giveWay() {
        if (
            this.state === SessionState.UPGRADING ||
            this.state === SessionState.REMOVING ||
            this.state === SessionState.CREATING
        )
            return false;
        if (this.connection.isClosed) return true;
        this.sendError('loggedin');
        this.connection.close('logged in again: ' + this.name);
        // Everything still running for this connection stops here, as when its
        // client leaves; the real close comes later and finds nothing to do.
        this.connection.isClosed = true;
        if (users.get(this.name) === this) users.delete(this.name);
        if (this.worldHandler && this.playerName)
            this.worldHandler.abandonPendingLogin(this.playerName, this);
        return true;
    }

    // At most USER_RATE_SOFT packets a second are handled; USER_RATE_HARD
    // closes the connection. The login screens send a handful per minute.
    _checkRate() {
        const now = Date.now();
        if (now - this._rateWindowStart >= 1000) {
            this._rateWindowStart = now;
            this._rateCount = 0;
        }
        this._rateCount++;
        if (this._rateCount === USER_RATE_HARD) {
            this.connection.close('Too many packets');
            return false;
        }
        return this._rateCount <= USER_RATE_SOFT;
    }

    // --- sending
    send(message) {
        this.connection.send(message);
    }

    // UC_ERROR: an error code, or (despite the name) the answer to a request
    // that worked, such as 'passwordChanged'; then whatever goes with it.
    sendError(code, ...details) {
        this.connection.send([UM.UC_ERROR, code, ...details]);
    }

    // UC_NOTICE: lines both clients show in a dialog.
    sendNotice(...lines) {
        this.connection.send([UM.UC_NOTICE, ...lines]);
    }

    // This connection's IP address ('' if unknown).
    remoteIp() {
        const sock = this.connection && this.connection._connection;
        return sock && sock.remoteAddress ? String(sock.remoteAddress) : '';
    }
}

mixin(User, AccountHandler, LoginHandler, PlayerHandler, CrazyGamesHandler);

export default User;
