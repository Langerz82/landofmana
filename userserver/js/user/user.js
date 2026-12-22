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
//   loginhandler.js    password and token logins
//   playerhandler.js   character list, create character, enter a gameserver
//   crazygames.js      CrazyGames account login / linking
// and are copied onto User.prototype at the bottom of this file, so they're
// called as this.handleX() exactly as before.

import { checkWithReason, logRejectedPacket } from '../net/rejectlog.js';
import { Types } from '../core/common.js';
import { MainConfig, users } from '../core/context.js';
import { mixin } from '../core/mixin.js';
import { findReservation } from '../world/reservations.js';
import AccountHandler from './accounthandler.js';
import LoginHandler from './loginhandler.js';
import PlayerHandler from './playerhandler.js';
import CrazyGamesHandler from './crazygames.js';

const isDebug = () => !!(MainConfig && MainConfig.debug);

const USER_RATE_SOFT = 10;
const USER_RATE_HARD = 50;

class User {
    constructor(connection) {
        const self = this;

        this.connection = connection;
        this.hashChallenge = connection.hash;
        connection.user = this;

        this.worldConnection = null;

        this.currentPlayer = null;
        this.players = [];

        this.loadedUser = false;
        this.loadedPlayer = false;
        this.player_loggedin = false;

        // Initialize Looks Array.
        // The account's looks: a base64 bit string, one bit per appearance
        // item, owned by the gameserver; passed through unread. '' = none
        // yet (the gameserver adds the starter looks).
        this.looks = '';

        this.gems = 0;

        // Optional account e-mail, set by handleCreateUser() from the
        // create-account window ('' = none given) and stored in the u:<name>
        // key's "email" field by DBLogic.createUser().
        this.email = '';

        // True for a guest account (PLAY AS GUEST) -- set by handleCreateGuest()
        // for a new one, or DBLogic.loadUserData() on login. Sent to the client
        // in UC_USER_INFO; handleUpgradeGuest() only works while it's set.
        this.isGuest = false;

        // Must start at 0 -- checkUser() does `++this.passwordTries`, and
        // incrementing an undefined value produces NaN forever, which made
        // `NaN > 3` always false and disabled the lockout-after-3-tries check.
        this.passwordTries = 0;

        // Same reasoning as passwordTries above - must start at 0. Counts
        // "username already taken" hits during registration (see
        // DatabaseHandler.createUser in redis.js), which now allows a
        // configurable number of retries (MainConfig.max_username_attempts)
        // before actually closing the connection, instead of disconnecting on
        // the very first taken name.
        this.usernameTries = 0;

        this.lastPacketTime = Date.now();
        // SECURITY: true while a login / account-create attempt is waiting on
        // bcrypt or Redis. See canStartAuth().
        this.authPending = false;

        this._rateWindowStart = 0;
        this._rateCount = 0;

        this.listener = function (message) {
            // Gone, or its place taken by a newer login (giveWay()).
            if (self.connection.isClosed) return;
            if (isDebug()) console.info('recv[0]=' + message);
            // SECURITY: the gameserver limits packets per connection
            // (packethandler.js _checkRate) but the userserver didn't, and
            // several packets here start a bcrypt hash or a Redis write.
            if (!self._checkRate()) return;
            const action = parseInt(message[0]);
            if (!action) return;

            const formatResult = checkWithReason(message);
            if (!formatResult.ok) {
                // Full detail (the format error and the packet itself, as a
                // ready `replay <packet>` command) goes to reject.log, not
                // here -- see rejectlog.js. `message` is still the full
                // array, type/action at [0] -- exactly what
                // formatChecker.check() takes, so JSON.stringify(message)
                // round-trips losslessly (unlike the close() reason below,
                // which coerces the array to a string via '+' and mangles
                // any object-valued field to "[object Object]").
                logRejectedPacket(
                    'source=user action=' + action + ' reason: ' + formatResult.reason,
                    JSON.stringify(message)
                );
                console.info('user: rejected ' + action + ' packet -- see reject.log');
                // The packet itself is in reject.log; don't copy up to 1 MB
                // of it into console.log as well.
                self.connection.close('Invalid value ' + action + ' packet format');
                return;
            }
            message.shift();

            switch (action) {
                case Types.UserMessages.CU_CREATE_USER:
                    self.handleCreateUser(message);
                    return;
                case Types.UserMessages.CU_LOGIN_USER:
                    self.handleLoginUser(message);
                    return;
                case Types.UserMessages.CU_FORGOT_PASSWORD:
                    self.handleForgotPassword(message);
                    return;
                case Types.UserMessages.CU_CREATE_GUEST:
                    self.handleCreateGuest(message);
                    return;
                case Types.UserMessages.CU_LOGIN_TOKEN:
                    self.handleLoginToken(message);
                    return;
                case Types.UserMessages.CU_LOGIN_CRAZYGAMES:
                    self.handleLoginCrazyGames(message);
                    return;
            }

            // The account is being renamed (SAVE ACCOUNT) or deleted: nothing else
            // may start on it until that is done.
            if (self.upgradingGuest || self.removingUser) return;

            if (!self.loadedUser) {
                console.info('Cannot Login User: ' + message);
                return;
            }

            switch (action) {
                case Types.UserMessages.CU_CREATE_PLAYER:
                    self.handleCreatePlayer(message);
                    return;
                case Types.UserMessages.CU_LOGIN_PLAYER:
                    self.handleLoginPlayer(message);
                    return;
                case Types.UserMessages.CU_REMOVE_USER:
                    self.handleRemoveUser(message);
                    return;
                case Types.UserMessages.CU_CHANGE_PASSWORD:
                    self.handleChangePassword(message);
                    return;
                case Types.UserMessages.CU_UPDATE_EMAIL:
                    self.handleUpdateEmail(message);
                    return;
                case Types.UserMessages.CU_UPGRADE_GUEST:
                    self.handleUpgradeGuest(message);
                    return;
                case Types.UserMessages.CU_SEND_INVITE:
                    self.handleSendInvite(message);
                    return;
                case Types.UserMessages.CU_MAKE_LOGIN_TOKEN:
                    self.handleMakeLoginToken();
                    return;
                case Types.UserMessages.CU_LINK_CRAZYGAMES:
                    self.handleLinkCrazyGames(message);
                    return;
            }

            if (!self.loadedPlayer) {
                console.info('Cannot Login: ' + message);
                return;
            }
        };

        this.connection.listen(this.listener);
    }

    // SECURITY: the login / create handlers set this.name from the packet
    // straight away, and every account action (change password, update
    // e-mail, make login token, create player...) trusts this.name once
    // loadedUser is set. Without this guard a logged-in client could send
    // CU_LOGIN_USER or CU_CREATE_USER again with someone else's name (wrong
    // password, or a name that is taken) -- the attempt failed, but this.name
    // stayed switched while loadedUser stayed true, so the next
    // CU_CHANGE_PASSWORD / CU_MAKE_LOGIN_TOKEN acted on the other account.
    // Two quick login packets (right password for one account, any password
    // for another) had the same effect through the async callbacks. Allow
    // one attempt at a time, and none once this connection is logged in.
    canStartAuth() {
        return !this.loadedUser && !this.hasLoggedIn && !this.authPending;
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

    // True while a character of this account is on its way into a world, or may
    // still enter one, with data loaded under the current account name -- the
    // account can't be renamed or deleted then. SECURITY: saving a guest account
    // while its character was loading left the bank both on the renamed account
    // and with the character in game.
    isEnteringWorld() {
        return !!(this.enteringWorld || this.createPlayerPending || findReservation(this.name));
    }

    endAuthAttempt() {
        this.authPending = false;
        // SECURITY: a token / CrazyGames verification only counts for the
        // login it was made for. If that login didn't complete, forget it so
        // a later password login on this connection can't inherit it.
        if (!this.hasLoggedIn && !this.loadedUser) {
            this.tokenVerifiedFor = null;
            this.authMethod = null;
        }
    }

    // The same account logs in again, with its password or token checked, while
    // this connection sits at the character list: the new one takes its place.
    // FIX: a player whose network dropped there was "already logged in" until
    // the dead connection was noticed, up to 45 seconds later. Returns false
    // while something that must not be cut short is running.
    giveWay() {
        if (this.upgradingGuest || this.removingUser || this.createPlayerPending) return false;
        if (this.connection.isClosed) return true;
        this.connection.send([Types.UserMessages.UC_ERROR, 'loggedin']);
        this.connection.close('logged in again: ' + this.name);
        // Everything still running for this connection stops here, as when its
        // client leaves; the real close comes later and finds nothing to do.
        this.connection.isClosed = true;
        if (users.get(this.name) === this) users.delete(this.name);
        if (this.worldHandler && this.playerName)
            this.worldHandler.abandonPendingLogin(this.playerName, this);
        return true;
    }

    send(message) {
        this.connection.send(message);
    }

    sendWorld(message) {
        this.worldConnection.send(message);
    }

    // This connection's IP address ('' if unknown).
    remoteIp() {
        const sock = this.connection && this.connection._connection;
        return sock && sock.remoteAddress ? String(sock.remoteAddress) : '';
    }
}

mixin(User, AccountHandler, LoginHandler, PlayerHandler, CrazyGamesHandler);

export default User;
