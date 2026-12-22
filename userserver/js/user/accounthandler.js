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

// Account handlers for a User (user.js): creating accounts and guests,
// upgrading a guest, invites, and changing/resetting the password, e-mail
// or the account itself. Mixed into User.prototype by user.js.

import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { Types, Utils } from '../core/common.js';
import { MainConfig, DBLogic, worldHandlers, users } from '../core/context.js';
import { mailConfigured, sendMail } from '../services/mailer.js';
import { createInvite, redeemInvite } from '../services/invites.js';
import {
    decryptPassword,
    makeTempPassword,
    BCRYPT_SALT_ROUNDS
} from './security.js';
import {
    loginFailures,
    resetByName,
    resetByIp,
    resetInProgress,
    RESET_IP_LIMIT,
    RESET_IP_WINDOW_MS,
    GUEST_NAME_RE,
    allowGuestFrom,
    loginKey,
    takeAccountPlace,
    releaseAccountPlace
} from './limits.js';

class AccountHandler {
    handleCreateUser(message) {
        const self = this;
        if (!this.canStartAuth()) return;
        let name = Utils.sanitize(message[0]);
        let hash = Utils.sanitize(message[1]);
        hash = Utils.btoa(hash);
        // Optional 3rd field (format.js allows it to be missing, for older
        // clients, or blank). Checked against Utils.checkInputEmail before
        // anything else so a bad address is answered with 'invalidemail' and
        // the player can fix it -- nothing is reserved or hashed for it.
        const email =
            typeof message[2] === 'string'
                ? message[2].trim()
                : '';

        console.info('Starting Client/Server Handshake');

        self.name = name.substr(0, 16).trim().toLowerCase();
        console.info('self.user.name=' + self.name);

        if (email !== '' && !Utils.checkInputEmail(email)) {
            self.connection.send([
                Types.UserMessages.UC_ERROR,
                'invalidemail'
            ]);
            return;
        }
        self.email = email;
        // (a PLAY AS GUEST or CrazyGames attempt on this connection that failed)
        self.isGuest = false;
        self.crazyGamesId = null;
        // Optional 4th field: an invite code (invites.js). Redeemed by
        // DBLogic.createUser once the account exists; a bad code is ignored.
        self.inviteCode = typeof message[3] === 'string' ? message[3] : '';

        const decrypt = decryptPassword(hash, this.hashChallenge);

        try {
            if (decrypt === null) {
                self.connection.send([
                    Types.UserMessages.UC_ERROR,
                    'servererror'
                ]);
                return;
            }
            if (!Utils.checkInputName(self.name)) {
                self.connection.send([
                    Types.UserMessages.UC_ERROR,
                    'invalidusername'
                ]);
                return;
            }

            self.accountPlace = takeAccountPlace(self.remoteIp());
            if (!self.accountPlace) {
                console.info('handleCreateUser: account limit reached for ' + self.remoteIp());
                self.connection.send([Types.UserMessages.UC_ERROR, 'accountlimit']);
                return;
            }

            // FIX: new accounts are now hashed with bcrypt instead of a single
            // round of sha1(password + salt) -- see BCRYPT_SALT_ROUNDS above for
            // why. bcrypt embeds its own per-hash salt in the resulting string, so
            // the separate `salt` field is no longer needed here (left blank;
            // checkUser() still reads it for legacy accounts). Using the async
            // bcrypt.hash (not hashSync) since bcrypt is deliberately slow and
            // this server is single-process -- a sync call would stall every
            // other connection on this server for the duration of the hash.
            self.authPending = true;
            bcrypt.hash(decrypt, BCRYPT_SALT_ROUNDS, (err, bcryptHash) => {
                if (err) {
                    console.error(
                        'handleCreateUser - bcrypt.hash failed: ' + err.message
                    );
                    self.endAuthAttempt();
                    self.releaseAccountPlace();
                    self.connection.send([
                        Types.UserMessages.UC_ERROR,
                        'servererror'
                    ]);
                    return;
                }

                self.hash = bcryptHash;
                self.salt = '';
                self.loggedInDate = Date.now();

                DBLogic.createUser(self);
            });
        } catch (e) {
            console.info('message=' + e.message);
            console.info('stack=' + e.stack);
        }
    }

    // The account wasn't made: don't count it (limits.js).
    releaseAccountPlace() {
        releaseAccountPlace(this.accountPlace);
        this.accountPlace = null;
    }

    // PLAY AS GUEST: [guestUsername, hash]. Creates an account like
    // handleCreateUser() does, flagged as a guest (no e-mail, and no free gems
    // until it's saved -- see DatabaseLogic.createUserValues). The client made
    // up the name and a random password and keeps both on the device, so it
    // logs back in to this account with an ordinary CU_LOGIN_USER next time.
    // A taken name (astronomically unlikely) is answered with 'userexists' like
    // a registration, and the client retries with another name.
    handleCreateGuest(message) {
        if (!this.canStartAuth()) return;

        const name = Utils.sanitize(message[0]).trim().toLowerCase();
        if (!GUEST_NAME_RE.test(name)) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'invalidusername']);
            return;
        }
        const sock = this.connection._connection;
        const ip = sock && sock.remoteAddress ? sock.remoteAddress : '';
        if (!allowGuestFrom(ip)) {
            console.info('handleCreateGuest: guest limit reached for ' + ip);
            this.connection.send([Types.UserMessages.UC_ERROR, 'guestlimit']);
            return;
        }

        const decrypt = decryptPassword(
            Utils.btoa(Utils.sanitize(message[1])),
            this.hashChallenge
        );
        if (decrypt === null) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'servererror']);
            return;
        }

        this.name = name;
        this.email = '';
        this.isGuest = true;
        this.crazyGamesId = null;
        this.authPending = true;
        bcrypt.hash(decrypt, BCRYPT_SALT_ROUNDS, (err, bcryptHash) => {
            if (err) {
                console.error('handleCreateGuest - bcrypt.hash failed: ' + err.message);
                this.endAuthAttempt();
                this.connection.send([Types.UserMessages.UC_ERROR, 'servererror']);
                return;
            }
            this.hash = bcryptHash;
            this.salt = '';
            this.loggedInDate = Date.now();
            console.info('Guest account: ' + this.name);
            DBLogic.createUser(this);
        });
    }

    // SAVE ACCOUNT, once logged in to a guest account: [username, hash, email].
    // Renames the account to the chosen username and gives it the new password
    // (hashed by the client with the new username, like a registration) and
    // e-mail -- see DatabaseLogic.upgradeGuest. Its characters, gems, bank and
    // looks all stay. Answers 'guestupgraded' with the new username, or
    // 'userexists' / 'invalidusername' / 'invalidemail' / 'upgradefail'.
    handleUpgradeGuest(message) {
        const send = (...data) =>
            this.connection.send([Types.UserMessages.UC_ERROR, ...data]);
        if (!this.isGuest || !this.name) {
            send('upgradefail');
            return;
        }
        // Same reason as handleRemoveUser: a character of this account that is
        // in game would keep saving to the old account name.
        const inGame = worldHandlers.some(
            (wh) => wh.loggedInUsers && wh.loggedInUsers.has(this.name)
        );
        if (inGame || this.isEnteringWorld()) {
            send('upgradefail');
            return;
        }

        const newName = Utils.sanitize(message[0]).substr(0, 16).trim().toLowerCase();
        const email = typeof message[2] === 'string' ? message[2].trim() : '';
        // Optional 4th field: the invite code this guest arrived with -- the
        // inviter is only rewarded now, once it's a real account (invites.js).
        const inviteCode = typeof message[3] === 'string' ? message[3] : '';
        if (!Utils.checkInputName(newName) || GUEST_NAME_RE.test(newName)) {
            send('invalidusername');
            return;
        }
        if (email !== '' && !Utils.checkInputEmail(email)) {
            send('invalidemail');
            return;
        }
        const decrypt = decryptPassword(
            Utils.btoa(Utils.sanitize(message[1])),
            this.hashChallenge
        );
        if (decrypt === null) {
            send('upgradefail');
            return;
        }
        // One upgrade at a time (bcrypt + a rename in Redis).
        if (this.upgradingGuest) return;
        this.upgradingGuest = true;

        bcrypt.hash(decrypt, BCRYPT_SALT_ROUNDS, (err, bcryptHash) => {
            if (err) {
                this.upgradingGuest = false;
                console.error('handleUpgradeGuest - bcrypt.hash failed: ' + err.message);
                send('upgradefail');
                return;
            }
            const oldName = this.name;
            DBLogic.upgradeGuest(this, newName, bcryptHash, email, (code) => {
                this.upgradingGuest = false;
                if (code) {
                    send(code);
                    return;
                }
                if (users.get(oldName) === this) users.delete(oldName);
                // (unless the client has gone: see checkUser())
                if (!this.connection.isClosed) users.set(newName, this);
                this.name = newName;
                this.email = email;
                this.isGuest = false;
                console.info('Guest account saved: ' + oldName + ' -> ' + newName);
                send('guestupgraded', newName);
                if (inviteCode) redeemInvite(newName, inviteCode, this.remoteIp());
            });
        });
    }

    // Invite window (both clients, once logged in): [friend's e-mail], '' for
    // just a link to share. Makes a one-time invite code (invites.js
    // createInvite) and e-mails it if an address was given and e-mail is set
    // up; when a new account is created with the code, this account gets
    // invite_reward_gems (default 1000) gems. At most invites_per_hour
    // (default 5) per rolling hour.
    // Answers 'invitesent' [code, link, invitesLeftThisHour, mailed 0/1], or
    // 'invitelimit' [minutes until the next one], 'inviteguest' (guest
    // accounts must SAVE ACCOUNT first), 'inviteself', 'invalidemail',
    // 'invitefail'.
    handleSendInvite(message) {
        const send = (...data) =>
            this.connection.send([Types.UserMessages.UC_ERROR, ...data]);
        if (this.isGuest) {
            send('inviteguest');
            return;
        }
        if (this.invitePending) return; // one at a time per connection
        const email = typeof message[0] === 'string' ? message[0].trim() : '';
        if (email !== '' && !Utils.checkInputEmail(email)) {
            send('invalidemail');
            return;
        }
        if (email !== '' && this.email && email.toLowerCase() === this.email.toLowerCase()) {
            send('inviteself');
            return;
        }
        this.invitePending = true;
        createInvite(this.name, email, (err, result) => {
            this.invitePending = false;
            if (err === 'invitelimit') {
                send('invitelimit', result.minutes);
                return;
            }
            if (err) {
                send('invitefail');
                return;
            }
            send('invitesent', result.code, result.link, result.left, result.mailed ? 1 : 0);
        });
    }

    // Records a failed "username already taken" registration attempt (called from
    // DatabaseHandler.createUser in redis.js) and enforces the configurable
    // MainConfig.max_username_attempts lockout (defaults to 5 if unset/non-numeric - `0` is
    // honored as an explicit "lock out immediately" value). Mirrors checkUser()'s
    // passwordTries handling below, just for registration instead of login. Sends the
    // UC_ERROR itself (with however many attempts remain as the 3rd element) and only closes
    // the connection once attempts are exhausted.
    handleUsernameTaken() {
        this.endAuthAttempt();
        this.releaseAccountPlace();
        // FIX: DBLogic.upgradeGuest() answers a taken name through here and
        // never calls handleUpgradeGuest()'s callback, so this stayed set and
        // every later SAVE ACCOUNT on the connection was silently ignored.
        this.upgradingGuest = false;
        const configuredMaxUsernameAttempts =
            typeof MainConfig !== 'undefined' && MainConfig
                ? MainConfig.max_username_attempts
                : undefined;
        const maxAttempts =
            typeof configuredMaxUsernameAttempts === 'number'
                ? configuredMaxUsernameAttempts
                : 5;
        const triesRemaining = maxAttempts - ++this.usernameTries;

        if (triesRemaining <= 0) {
            this.connection.send([
                Types.UserMessages.UC_ERROR,
                'userexists',
                0
            ]);
            this.connection.close(
                'Username not available: ' +
                    this.name +
                    ' (max attempts reached)'
            );
        } else {
            this.connection.send([
                Types.UserMessages.UC_ERROR,
                'userexists',
                triesRemaining
            ]);
        }
    }

    // Change-password window (both clients, on the character-select screen):
    // [newHash], the new password wrapped like a login's. Only reaches here once this
    // connection has logged in (see the listener: it's dispatched after the
    // `loadedUser` check), so the account is this.name and the old password isn't
    // asked for again. Answers 'passwordChanged' or 'passwordfail'.
    handleChangePassword(message) {
        if (!this.requirePasswordSession('change your password', 'passwordfail')) return;
        // SECURITY: one change at a time, at most one every few seconds --
        // each is a bcrypt hash on libuv's small thread pool (which zlib and
        // file I/O share) plus several Redis writes.
        const now = Date.now();
        if (this.changingPassword || now - (this.lastPasswordChange || 0) < 5000) return;
        const newHash = Utils.btoa(Utils.sanitize(message[0]));
        const newPassword = decryptPassword(newHash, this.hashChallenge);
        if (newPassword === null || !this.name) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'passwordfail']);
            return;
        }
        this.changingPassword = true;
        this.lastPasswordChange = now;
        bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS, (err, bcryptHash) => {
            this.changingPassword = false;
            if (err) {
                console.error(
                    'handleChangePassword - bcrypt.hash failed: ' + err.message
                );
                this.connection.send([
                    Types.UserMessages.UC_ERROR,
                    'passwordfail'
                ]);
                return;
            }
            DBLogic.savePassword(this.name, bcryptHash, '');
            // a pending forgot-password reset no longer applies
            DBLogic.clearUserFields(this.name, ['resetHash', 'resetExpires']);
            DBLogic.revokeLoginTokens(this.name); // remembered devices must log in again
            this.madeLoginToken = false; // this device may ask for a new one
            console.info('Password changed: ' + this.name);
            this.connection.send([
                Types.UserMessages.UC_ERROR,
                'passwordChanged'
            ]);
        });
    }

    // Forgot-password window (both clients' login screen): [username, email]. If the
    // username exists and the e-mail matches the one saved on the account (from the
    // create-account window), a random 8-character temporary password is e-mailed to
    // it and becomes the account's password -- saved only once the e-mail has been
    // sent, so a mail failure never locks anyone out. The player logs in with it and
    // changes it with the PASSWORD button on the character-select screen.
    //
    // The client always gets the same 'passwordreset' answer whether or not anything
    // matched, so this can't be used to find out which usernames or e-mails exist.
    // Other answers: 'invalidusername' / 'invalidemail' (bad input), 'mailunavailable'
    // (no SMTP set up in config.json), 'resetwait' (more than RESET_IP_LIMIT requests
    // per hour from this address, matched or not).
    //
    // Once a temporary password has been sent, that username gets no further e-mails
    // for password_reset_cooldown_minutes (default 15) -- later requests in that time
    // still get 'passwordreset' and are skipped quietly (a different answer would
    // reveal that the username and e-mail matched). The cooldown only starts on an
    // actual send, so a player who mistyped the e-mail can retry straight away.
    handleForgotPassword(message) {
        if (this.loadedUser || this.hasLoggedIn) return;

        const name = Utils.sanitize(message[0]).substr(0, 16).trim().toLowerCase();
        const email = typeof message[1] === 'string' ? message[1].trim() : '';
        const send = (code) =>
            this.connection.send([Types.UserMessages.UC_ERROR, code]);

        if (!Utils.checkInputName(name)) {
            send('invalidusername');
            return;
        }
        if (!Utils.checkInputEmail(email)) {
            send('invalidemail');
            return;
        }
        if (!mailConfigured()) {
            send('mailunavailable');
            return;
        }

        const now = Date.now();
        const configuredCooldown =
            typeof MainConfig !== 'undefined' && MainConfig
                ? MainConfig.password_reset_cooldown_minutes
                : undefined;
        const cooldownMs =
            (typeof configuredCooldown === 'number' ? configuredCooldown : 15) *
            60 * 1000;
        const sock = this.connection && this.connection._connection;
        const ip = sock && sock.remoteAddress ? sock.remoteAddress : '';
        const ipTimes = (resetByIp.get(ip) || []).filter(
            (t) => now - t < RESET_IP_WINDOW_MS
        );
        if (ipTimes.length >= RESET_IP_LIMIT) {
            send('resetwait');
            return;
        }
        ipTimes.push(now);
        resetByIp.set(ip, ipTimes);

        // Same answer whatever happens next (see above).
        send('passwordreset');

        const last = resetByName.get(name);
        if (last !== undefined && now - last < cooldownMs) {
            console.info('Forgot password: ' + name + ' is in its cooldown');
            return;
        }
        // FIX: the cooldown starts once the e-mail has gone, so requests sent
        // together each got one, and only the last password worked.
        if (resetInProgress.has(name)) return;
        resetInProgress.add(name);

        DBLogic.getUserEmail(name, (stored) => {
            if (!stored || stored.toLowerCase() !== email.toLowerCase()) {
                resetInProgress.delete(name);
                console.info('Forgot password: no match for ' + name);
                return;
            }
            const tempPassword = makeTempPassword();
            // Stored the way a login sends it: the clients hash sha1(username +
            // password) (hex) before encrypting it, and that's what gets bcrypted.
            const loginValue = crypto
                .createHash('sha1')
                .update(name + tempPassword)
                .digest('hex');
            bcrypt.hash(loginValue, BCRYPT_SALT_ROUNDS, (err, bcryptHash) => {
                if (err) {
                    resetInProgress.delete(name);
                    console.error(
                        'handleForgotPassword - bcrypt.hash failed: ' + err.message
                    );
                    return;
                }
                // How long the e-mailed temporary password can confirm the
                // reset: config.json "password_reset_expiry_hours", default 24.
                const configuredResetHours =
                    typeof MainConfig !== 'undefined' && MainConfig
                        ? MainConfig.password_reset_expiry_hours
                        : undefined;
                const resetHours =
                    typeof configuredResetHours === 'number' && configuredResetHours > 0
                        ? configuredResetHours
                        : 24;
                const serverName =
                    (typeof MainConfig !== 'undefined' &&
                        MainConfig &&
                        MainConfig.server_name) ||
                    'Land of Mana';
                const text =
                    'Hello ' + name + ',\n\n' +
                    'A new password was requested for your ' + serverName +
                    ' account.\n\n' +
                    'Your temporary password is: ' + tempPassword + '\n\n' +
                    'To confirm the reset, log in with it within ' + resetHours +
                    ' hours, then choose a new password with the PASSWORD button ' +
                    'on the character screen. Your current password keeps working ' +
                    'until you do.\n\n' +
                    'If you did not ask for this, you can ignore this e-mail: nothing ' +
                    'changes, and logging in with your current password cancels it.\n';
                sendMail(
                    stored,
                    serverName + ' - your temporary password',
                    text,
                    (ok) => {
                        resetInProgress.delete(name);
                        if (!ok) return; // nothing stored, nothing changes
                        resetByName.set(name, Date.now());
                        // SECURITY: the reset used to replace the password (and
                        // log out remembered devices) right here, so anyone who
                        // knew a player's username and e-mail could lock them out
                        // of their account. Now the temporary password is only
                        // kept as a pending reset; it replaces the real one when
                        // it's used to log in (the e-mail is the confirmation),
                        // see checkUser() in loginhandler.js.
                        DBLogic.setUserFields(name, {
                            resetHash: bcryptHash,
                            resetExpires: String(Date.now() + resetHours * 3600 * 1000)
                        });
                        loginFailures.delete(loginKey({ connection: this.connection, name }));
                        console.info('Forgot password: temporary password sent for ' + name);
                    }
                );
            });
        });
    }

    // Settings window (both clients, once logged in -- dispatched after the
    // `loadedUser` check): [email], '' to remove it. Answers 'emailupdated', or
    // 'invalidemail' / 'emailfail'. The e-mail is what the forgot-password window
    // checks against.
    handleUpdateEmail(message) {
        if (!this.requirePasswordSession('change your e-mail', 'emailfail')) return;
        const email = typeof message[0] === 'string' ? message[0].trim() : '';
        if (email !== '' && !Utils.checkInputEmail(email)) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'invalidemail']);
            return;
        }
        DBLogic.saveUserEmail(this.name, email, (ok) => {
            if (!ok) {
                this.connection.send([Types.UserMessages.UC_ERROR, 'emailfail']);
                return;
            }
            this.email = email;
            console.info('E-mail updated: ' + this.name);
            this.connection.send([Types.UserMessages.UC_ERROR, 'emailupdated']);
        });
    }

    handleRemoveUser(message) {
        const self = this;
        let hash = Utils.sanitize(message[1]);
        hash = Utils.btoa(hash);

        console.info('self.name=' + self.name);
        try {
            // FIX: deleting an account that is in game right now let the
            // gameserver's next save recreate part of it (savePlayerUserInfo
            // re-adds the username and user record).
            const inGame = worldHandlers.some(
                (wh) => wh.loggedInUsers && wh.loggedInUsers.has(self.name)
            );
            if (inGame || self.isEnteringWorld()) {
                self.connection.send([
                    Types.UserMessages.UC_ERROR,
                    'removed_user_fail'
                ]);
                return;
            }

            self.hash = hash;
            // SECURITY: the password sent with the request is always checked,
            // even after a remembered login (checkUser used to skip it). Not
            // for a CrazyGames login: those accounts have no password their
            // player knows, and the CrazyGames sign-in is fresh proof.
            self.forcePasswordCheck = self.authMethod !== 'crazygames';

            self.removingUser = true; // the connection closes afterwards
            DBLogic.removeUser(self);
        } catch (e) {
            console.info('message=' + e.message);
            console.info('stack=' + e.stack);
        }
    }
}

export default AccountHandler;
