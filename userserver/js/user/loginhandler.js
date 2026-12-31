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

// Login handlers for a User (user.js): password and remember-me token
// logins, whether an account may log in, and the character list and notices
// sent after it. Mixed into User.prototype by user.js.
//
// A login: login() loads the account, checkCredential() asks credentials.js
// whether the password or token is right, admit() decides whether the account
// may log in now, and showCharacters() sends the character list.

import crypto from 'crypto';
import { Types, Utils } from '../core/common.js';
import { MainConfig, DBLogic, worldHandlers, users } from '../core/context.js';
import { inBackground } from '../core/background.js';
import { findReservation } from '../world/reservations.js';
import { NO_ACCOUNT, cleanUsername, unwrapPassword, verifyCredential } from './credentials.js';
import { LOGIN_TOKEN_TTL, LOGIN_TOKEN_RE, tokenHash } from './security.js';
import { SessionState } from './sessionstate.js';
import {
    clearLoginFailures,
    isAddressGuessing,
    isLoginBlocked,
    recordLoginFailure,
    isAccountUnderAttack
} from './limits.js';
import { addressGroup } from '../../shared/server/ws/connectionlimit.js';


class PlayerSummary {
    constructor(index, db_player) {
        this.index = index;
        this.name = db_player.name;
        this.exp = db_player.exp;
        this.colors = db_player.colors;
        this.sprites = db_player.sprites;
    }

    toArray() {
        return [
            this.index,
            this.name,
            this.exp,
            this.colors[0],
            this.colors[1],
            this.sprites[0],
            this.sprites[1]
        ];
    }
}

class LoginHandler {
    // [username, password, the password hashed with a renamed account's old
    // name(s)] -- see credentials.js.
    async handleLoginUser(message) {
        if (!this.canStartAuth()) return;
        const credential = {
            method: 'password',
            hash: unwrapPassword(message[1]),
            legacyHashes: Array.isArray(message[2]) ? message[2].slice(0, 2).map(unwrapPassword) : null
        };
        this.name = cleanUsername(message[0]);
        console.info('Password login: ' + this.name);
        if (!Utils.checkInputName(this.name)) {
            this.sendError('invalidname');
            return;
        }
        if (this.refuseBlocked()) return;
        await this.login(credential);
    }

    // CONTINUE on the clients' start screen: [username, token], a remember-me
    // token from handleMakeLoginToken instead of the password. A token that's
    // unknown, expired, revoked or for another account is answered 'invalidtoken'
    // (and counts as a failed login), and the client falls back to the login form.
    async handleLoginToken(message) {
        if (!this.canStartAuth()) return;
        const name = cleanUsername(message[0]);
        const token = String(message[1]);
        if (!Utils.checkInputName(name) || !LOGIN_TOKEN_RE.test(token)) {
            this.sendError('invalidtoken');
            return;
        }
        this.name = name;
        if (this.refuseBlocked()) return;
        this.moveTo(SessionState.AUTHENTICATING);
        try {
            if (!(await DBLogic.useLoginToken(name, tokenHash(token), LOGIN_TOKEN_TTL))) {
                console.info('Token login refused: ' + name);
                recordLoginFailure(this.remoteIp(), this.name);
                this.endAuthAttempt();
                this.sendError('invalidtoken');
                return;
            }
        } catch (err) {
            this.failAuthAttempt('handleLoginToken', err);
            return;
        }
        console.info('Token login: ' + name);
        await this.login({ method: 'token' });
    }

    // Too many failed logins to this account from this address.
    refuseBlocked() {
        if (!isLoginBlocked(this.remoteIp(), this.name)) return false;
        this.sendError('invalidlogin', 0);
        this.connection.close('Too many failed logins: ' + this.name);
        return true;
    }

    // Logs in to the account this.name with a credential (credentials.js).
    async login(credential) {
        this.moveTo(SessionState.AUTHENTICATING);
        this.loggedInDate = Date.now();
        let account;
        try {
            account = await DBLogic.loadAccount(this.name);
            // A token proves nothing for an account that is gone.
            const proof = account ? credential : { ...credential, method: 'password', hash: credential.hash || '' };
            if (
                this.refuseUnderAttack(account || NO_ACCOUNT, proof) ||
                !(await this.checkCredential(account || NO_ACCOUNT, proof)) ||
                !this.admit(account)
            ) {
                this.endAuthAttempt();
                return;
            }
        } catch (err) {
            this.failAuthAttempt('login', err);
            return;
        }
        this.authMethod = credential.method;
        Object.assign(this, DBLogic.profileOf(account));
        inBackground(DBLogic.recordLogin(this.name, this.remoteIp(), account.ipAddresses || []), 'recordLogin');
        await this.showCharacters();
    }

    // A database (or bcrypt) error during a login or new account: it can be
    // tried again.
    failAuthAttempt(what, err) {
        console.error(what + ' ' + this.name + ': ' + ((err && err.stack) || err));
        this.endAuthAttempt();
        this.sendError('servererror');
    }

    // SECURITY: failed logins are limited per (address, username), which doesn't
    // slow down guesses spread over many addresses. Once an account has had many
    // failures from anywhere, password logins to it from addresses it has never
    // logged in from are paused -- refused before the password is even checked,
    // so they reveal nothing. Addresses the owner has used keep working, so an
    // attacker can't lock the owner out this way.
    // The same for an address with many failures to any accounts: it can still log
    // in to those that have been used from there.
    refuseUnderAttack(account, credential) {
        if (credential.method !== 'password') return false;
        const hunted = isAccountUnderAttack(this.name);
        if (!hunted && !isAddressGuessing(this.remoteIp())) return false;
        const from = addressGroup(this.remoteIp());
        if ((account.ipAddresses || []).some((known) => addressGroup(known) === from)) return false;
        console.warn('Login paused (' + (hunted ? 'account under attack, new address' :
            'many failed logins from ' + from) + '): ' + this.name);
        this.sendNotice(
            hunted
                ? 'There have been many failed logins to this account, so logins from ' +
                    'new places are paused for a few minutes.'
                : 'There have been many failed logins from your network, so logins to accounts ' +
                    'not used from there before are paused for a few minutes.',
            'Please try again later, or use Forgot password on the login screen.'
        );
        this.sendError('invalidlogin');
        this.connection.close('Login paused: ' + this.name);
        return true;
    }

    // Whether the credential is right for the account. If not, the client has
    // been told and the failure counted; if so, whatever it changes on the
    // account is on its way to the database.
    async checkCredential(account, credential) {
        const result = await verifyCredential(account, credential, this.hashChallenge);
        if (result.status === 'renamed') {
            // SECURITY: counted, though not as one of this connection's tries: it
            // says that the password didn't match. A real player needs it once.
            recordLoginFailure(this.remoteIp(), this.name);
            this.sendError('legacyname', ...result.names);
            return false;
        }
        if (result.status !== 'right') {
            this.refusePassword();
            return false;
        }
        clearLoginFailures(this.remoteIp(), this.name);
        if (result.newHash) inBackground(DBLogic.savePassword(this.name, result.newHash), 'savePassword');
        if (result.clear.length > 0) inBackground(DBLogic.clearUserFields(this.name, result.clear), 'clearUserFields');
        if (result.wasReset) {
            inBackground(DBLogic.revokeLoginTokens(this.name), 'revokeLoginTokens');
            console.info('Password reset confirmed (temporary password used): ' + this.name);
        }
        return true;
    }

    // Counts a wrong password and says how many tries are left; none left closes
    // the connection ("max_password_attempts" in config.json; 0 is a real value).
    refusePassword() {
        recordLoginFailure(this.remoteIp(), this.name);
        const triesRemaining = Math.max(0, MainConfig.max_password_attempts - ++this.passwordTries);
        this.sendError('invalidlogin', triesRemaining);
        if (triesRemaining === 0) this.connection.close('Wrong Password: ' + this.name);
    }

    // Whether the account, its password known to be right, may log in now; if so
    // it is logged in when this returns. Only now are bans and "already logged
    // in" answered: before the password, they would tell anyone who asks. Nothing
    // here may wait: two logins must not both find the account free.
    admit(account) {
        const now = Date.now();
        // A ban on the account itself, or in the list every gameserver shares.
        const banEnd = parseInt(account.banTime, 10) + parseInt(account.banDuration, 10);
        if (banEnd > now || parseInt(account.userBanTime, 10) > now) {
            this.sendError('ban');
            this.connection.close('Closing connection to: ' + this.name);
            return false;
        }
        // The client can be gone by now. Its close handler has already run, so
        // logging the account in would lock it until a restart.
        if (this.connection.isClosed) return false;

        const other = users.get(this.name);
        if (this.isInGame() || (other && !other.giveWay())) {
            this.sendError('loggedin');
            this.connection.close('user logged in.');
            return false;
        }
        this.enterSession();
        // Keep them in the world while they pick their character.
        for (const wh of worldHandlers)
            if (wh.lostPlayers.has(this.name)) wh.send([Types.UserMessages.UW_PLAYER_HOLD, this.name]);
        console.info('LOGIN: ' + this.name);
        return true;
    }

    // In a world right now -- unless they only lost the connection to it: then
    // they may go back in.
    isInGame() {
        return (
            !!findReservation(this.name)?.inGame ||
            worldHandlers.some((wh) => wh.loggedInUsers.has(this.name) && !wh.lostPlayers.has(this.name))
        );
    }

    // From here on this connection is the account's.
    enterSession() {
        this.moveTo(SessionState.LOADING_LIST);
        users.set(this.name, this);
    }

    // The account's settings, notices and characters, for the character screen.
    async showCharacters() {
        let characters;
        try {
            characters = await DBLogic.loadPlayerSummaries(this.name);
        } catch (err) {
            // The account is logged in on this connection, so trying again on
            // another would be "already logged in": close it, which logs it out.
            console.error('showCharacters ' + this.name + ': ' + err);
            this.sendError('servererror');
            this.connection.close();
            return;
        }
        if (this.connection.isClosed) return; // (its notices are for the next login)
        this.moveTo(SessionState.CHOOSING);
        this.connection.send([
            Types.UserMessages.UC_USER_INFO,
            this.email,
            this.isGuest ? 1 : 0,
            // Gems for each friend who joins from an invite, for the invite
            // window's text.
            MainConfig.invite_reward_gems
        ]);
        this.sendNotices();
        this.players = characters.map((c, i) => new PlayerSummary(i, c));
        this.connection.send(
            this.players.length === 0
                ? [Types.UserMessages.UC_PLAYER_SUM, '0']
                : [Types.UserMessages.UC_PLAYER_SUM, this.players.length, ...this.players.flatMap((p) => p.toArray())]
        );
    }

    // One-time account notices, sent once and then removed from the account.
    sendNotices() {
        if (this.notices.length === 0) return;
        this.sendNotice(...this.notices);
        inBackground(DBLogic.clearUserFields(this.name, ['notices']), 'clearing notices');
        this.notices = [];
    }

    // A character just created joins the list.
    addPlayerSummary(db_player) {
        this.players.push(new PlayerSummary(this.players.length, db_player));
    }

    // "Remember" ticked on a login or new account (non-guest accounts only --
    // guests are remembered by their device-made password): makes a
    // remember-me token. Answered 'logintoken' [token]; nothing if it fails.
    async handleMakeLoginToken() {
        if (this.isGuest || this.madeLoginToken) return;
        this.madeLoginToken = true; // one per connection
        const token = crypto.randomBytes(32).toString('hex');
        await DBLogic.saveLoginToken(this.name, tokenHash(token), LOGIN_TOKEN_TTL);
        this.sendError('logintoken', token);
    }

    // SECURITY: a remembered login proves less than the password does (the token
    // sits on the device), so it may not change the password or e-mail or link a
    // CrazyGames account: anyone holding a copied token could lock the owner out
    // for good. Returns true if this session may do `what`; otherwise tells the
    // player why, followed by `failCode`, a code the clients already handle.
    // (A CrazyGames account has no password its player knows; the CrazyGames
    // sign-in itself is fresh proof.)
    requirePasswordSession(what, failCode) {
        if (this.authMethod !== 'token') return true;
        console.info(what + ' refused for a remembered login: ' + this.name);
        this.sendNotice(
            'For your security, you can\'t ' + what + ' after a remembered login.',
            'Log out, log in again with your password, then try again. ' +
                'Forgot it? Use Forgot password on the login screen.'
        );
        this.sendError(failCode);
        return false;
    }
}

export default LoginHandler;
