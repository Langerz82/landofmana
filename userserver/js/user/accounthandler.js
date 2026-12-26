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
import { inBackground } from '../core/background.js';
import { NEW_ACCOUNT_GEMS } from '../database/limits.js';
import { mailConfigured, sendMail } from '../services/mailer.js';
import { createInvite, redeemInvite } from '../services/invites.js';
import { funnelNewAccount, funnelGuestSaved } from '../services/funnel.js';
import { cleanUsername, unwrapPassword } from './credentials.js';
import { decryptPassword, makeTempPassword, BCRYPT_SALT_ROUNDS } from './security.js';
import { SessionState } from './sessionstate.js';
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

const DEFAULT_USERNAME_ATTEMPTS = 5;
const DEFAULT_RESET_COOLDOWN_MINUTES = 15;
const DEFAULT_RESET_EXPIRY_HOURS = 24;
const PASSWORD_CHANGE_MS = 5000;

// An optional text field of a packet: '' when missing (older clients).
const optionalText = (raw) => (typeof raw === 'string' ? raw.trim() : '');

class AccountHandler {
    // [username, password, email, invite code]; the last two may be missing.
    async handleCreateUser(message) {
        if (!this.canStartAuth()) return;
        this.name = cleanUsername(message[0]);
        console.info('New account: ' + this.name);

        const email = optionalText(message[2]);
        if (email !== '' && !Utils.checkInputEmail(email)) {
            this.sendError('invalidemail');
            return;
        }
        const password = decryptPassword(unwrapPassword(message[1]), this.hashChallenge);
        if (password === null) {
            this.sendError('servererror');
            return;
        }
        if (!Utils.checkInputName(this.name)) {
            this.sendError('invalidusername');
            return;
        }
        this.accountPlace = takeAccountPlace(this.remoteIp());
        if (!this.accountPlace) {
            console.info('handleCreateUser: account limit reached for ' + this.remoteIp());
            this.sendError('accountlimit');
            return;
        }
        await this.register(password, { email, inviteCode: message[3] });
    }

    // PLAY AS GUEST: [guestUsername, password]. Creates an account flagged as a
    // guest (no e-mail, and no free gems until it's saved). The client made up
    // the name and a random password and keeps both on the device, so it logs
    // back in to this account with an ordinary CU_LOGIN_USER next time.
    // A taken name (astronomically unlikely) is answered with 'userexists' like
    // a registration, and the client retries with another name.
    async handleCreateGuest(message) {
        if (!this.canStartAuth()) return;
        const name = cleanUsername(message[0]);
        if (!GUEST_NAME_RE.test(name)) {
            this.sendError('invalidusername');
            return;
        }
        if (!allowGuestFrom(this.remoteIp())) {
            console.info('handleCreateGuest: guest limit reached for ' + this.remoteIp());
            this.sendError('guestlimit');
            return;
        }
        const password = decryptPassword(unwrapPassword(message[1]), this.hashChallenge);
        if (password === null) {
            this.sendError('servererror');
            return;
        }
        this.name = name;
        console.info('Guest account: ' + name);
        await this.register(password, { isGuest: true });
    }

    // Makes the account this.name and logs it in. crazyGamesId: the CrazyGames
    // user it belongs to (crazygames.js).
    async register(password, { email = '', isGuest = false, inviteCode = '', crazyGamesId = null }) {
        this.moveTo(SessionState.AUTHENTICATING);
        try {
            // (async: bcrypt is slow on purpose, and this server is one process)
            const hash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
            this.loggedInDate = Date.now();
            const created = await DBLogic.createAccount({
                name: this.name, hash, email, isGuest, ip: this.remoteIp()
            });
            if (!created) {
                this.handleUsernameTaken();
                return;
            }
        } catch (err) {
            this.releaseAccountPlace();
            this.failAuthAttempt('register', err);
            return;
        }
        funnelNewAccount(this.name, isGuest); // drop-off counters
        if (crazyGamesId) inBackground(this.linkNewAccount(crazyGamesId), 'linkNewAccount');
        // (a guest's invite counts when the account is saved: handleUpgradeGuest())
        if (inviteCode && !isGuest) redeemInvite(this.name, inviteCode, this.remoteIp());

        // The client may have gone meanwhile: the account is made, but logging it
        // in would lock it until a restart.
        if (this.connection.isClosed) {
            this.endAuthAttempt();
            return;
        }
        this.authMethod = crazyGamesId ? 'crazygames' : 'password';
        this.email = email;
        this.isGuest = isGuest;
        this.gems = isGuest ? 0 : NEW_ACCOUNT_GEMS;
        this.enterSession();
        await this.showCharacters();
    }

    // The account wasn't made: don't count it (limits.js).
    releaseAccountPlace() {
        releaseAccountPlace(this.accountPlace);
        this.accountPlace = null;
    }

    // A new account's name, or the one chosen for a guest account, is taken: says
    // how many more can be tried; none left closes the connection
    // ("max_username_attempts" in config.json; 0 is a real value).
    handleUsernameTaken() {
        this.endAuthAttempt();
        this.releaseAccountPlace();
        const configured = MainConfig?.max_username_attempts;
        const maxAttempts = typeof configured === 'number' ? configured : DEFAULT_USERNAME_ATTEMPTS;
        const triesRemaining = Math.max(0, maxAttempts - ++this.usernameTries);
        this.sendError('userexists', triesRemaining);
        if (triesRemaining === 0)
            this.connection.close('Username not available: ' + this.name + ' (max attempts reached)');
    }

    // In a world, or lost from one and not out of it yet.
    isInAnyWorld() {
        return worldHandlers.some((wh) => wh.loggedInUsers.has(this.name));
    }

    // SAVE ACCOUNT, once logged in to a guest account: [username, password, email,
    // invite code]. Renames the account to the chosen username and gives it the
    // new password (hashed by the client with the new username, like a
    // registration) and e-mail. Its characters, gems, bank and looks all stay.
    // Answers 'guestupgraded' with the new username, or 'userexists' /
    // 'invalidusername' / 'invalidemail' / 'upgradefail'.
    async handleUpgradeGuest(message) {
        // A character of this account that is in game, or on its way there, would
        // keep saving to the old account name.
        if (!this.isGuest || this.isInAnyWorld() || this.isEnteringWorld()) {
            this.sendError('upgradefail');
            return;
        }
        const newName = cleanUsername(message[0]);
        const email = optionalText(message[2]);
        if (!Utils.checkInputName(newName) || GUEST_NAME_RE.test(newName)) {
            this.sendError('invalidusername');
            return;
        }
        if (email !== '' && !Utils.checkInputEmail(email)) {
            this.sendError('invalidemail');
            return;
        }
        const password = decryptPassword(unwrapPassword(message[1]), this.hashChallenge);
        if (password === null) {
            this.sendError('upgradefail');
            return;
        }

        const oldName = this.name;
        let saved = false;
        this.moveTo(SessionState.UPGRADING);
        try {
            const hash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
            saved = await DBLogic.upgradeGuest(oldName, newName, hash, email);
        } catch (err) {
            console.error('handleUpgradeGuest ' + oldName + ' -> ' + newName + ': ' + err);
            this.sendError('upgradefail');
            return;
        } finally {
            this.moveTo(SessionState.CHOOSING);
        }
        if (!saved) {
            this.handleUsernameTaken();
            return;
        }
        if (users.get(oldName) === this) users.delete(oldName);
        // (unless the client has gone: see admit())
        if (!this.connection.isClosed) users.set(newName, this);
        this.name = newName;
        this.email = email;
        this.isGuest = false;
        this.gems += NEW_ACCOUNT_GEMS;
        this.authMethod = 'password'; // it has one now, also if CrazyGames made it
        funnelGuestSaved(oldName, newName); // drop-off counters
        console.info('Guest account saved: ' + oldName + ' -> ' + newName);
        this.sendError('guestupgraded', newName);
        // The invite code this guest arrived with: the inviter is only rewarded
        // for a real account.
        if (message[3]) redeemInvite(newName, message[3], this.remoteIp());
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
    async handleSendInvite(message) {
        if (this.isGuest) {
            this.sendError('inviteguest');
            return;
        }
        if (this.invitePending) return; // one at a time per connection
        const email = optionalText(message[0]);
        if (email !== '' && !Utils.checkInputEmail(email)) {
            this.sendError('invalidemail');
            return;
        }
        if (email !== '' && email.toLowerCase() === this.email.toLowerCase()) {
            this.sendError('inviteself');
            return;
        }
        this.invitePending = true;
        try {
            const invite = await createInvite(this.name, email);
            if (invite.limited) this.sendError('invitelimit', invite.minutes);
            else this.sendError('invitesent', invite.code, invite.link, invite.left, invite.mailed ? 1 : 0);
        } catch (err) {
            console.warn('handleSendInvite: ' + err);
            this.sendError('invitefail');
        } finally {
            this.invitePending = false;
        }
    }

    // Change-password window (both clients, on the character-select screen):
    // [new password], wrapped like a login's. The old one isn't asked for again.
    // Answers 'passwordChanged' or 'passwordfail'.
    async handleChangePassword(message) {
        if (!this.requirePasswordSession('change your password', 'passwordfail')) return;
        // SECURITY: one change at a time, at most one every few seconds --
        // each is a bcrypt hash on libuv's small thread pool (which zlib and
        // file I/O share) plus several Redis writes.
        const now = Date.now();
        if (this.changingPassword || now - this.lastPasswordChange < PASSWORD_CHANGE_MS) return;
        const password = decryptPassword(unwrapPassword(message[0]), this.hashChallenge);
        if (password === null) {
            this.sendError('passwordfail');
            return;
        }
        this.changingPassword = true;
        this.lastPasswordChange = now;
        try {
            const hash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
            await DBLogic.changePassword(this.name, hash);
            this.madeLoginToken = false; // this device may ask for a new one
            console.info('Password changed: ' + this.name);
            this.sendError('passwordChanged');
        } catch (err) {
            console.error('handleChangePassword ' + this.name + ': ' + err);
            this.sendError('passwordfail');
        } finally {
            this.changingPassword = false;
        }
    }

    // Forgot-password window (both clients' login screen): [username, email]. If the
    // username exists and the e-mail matches the one saved on the account, a random
    // 8-character temporary password is e-mailed to it. It becomes the account's
    // password when it is used to log in (credentials.js): until then the real one
    // keeps working, so nobody can lock a player out by asking for a reset.
    //
    // The client always gets the same 'passwordreset' answer whether or not anything
    // matched, so this can't be used to find out which usernames or e-mails exist.
    // Other answers: 'invalidusername' / 'invalidemail' (bad input), 'mailunavailable'
    // (no SMTP set up in config.json), 'resetwait' (more than RESET_IP_LIMIT requests
    // per hour from this address, matched or not).
    async handleForgotPassword(message) {
        if (this.isLoggedIn) return;
        const name = cleanUsername(message[0]);
        const email = optionalText(message[1]);
        if (!Utils.checkInputName(name)) {
            this.sendError('invalidusername');
            return;
        }
        if (!Utils.checkInputEmail(email)) {
            this.sendError('invalidemail');
            return;
        }
        if (!mailConfigured()) {
            this.sendError('mailunavailable');
            return;
        }
        const now = Date.now();
        const ip = this.remoteIp();
        const ipTimes = (resetByIp.get(ip) || []).filter((t) => now - t < RESET_IP_WINDOW_MS);
        if (ipTimes.length >= RESET_IP_LIMIT) {
            this.sendError('resetwait');
            return;
        }
        resetByIp.set(ip, [...ipTimes, now]);

        // Same answer whatever happens next (see above).
        this.sendError('passwordreset');

        // Once a temporary password has been sent, that username gets no further
        // e-mails for a while. The cooldown only starts on an actual send, so a
        // player who mistyped the e-mail can retry straight away.
        const configured = MainConfig?.password_reset_cooldown_minutes;
        const cooldownMs = (typeof configured === 'number' ? configured : DEFAULT_RESET_COOLDOWN_MINUTES) * 60 * 1000;
        if (now - (resetByName.get(name) ?? -Infinity) < cooldownMs) {
            console.info('Forgot password: ' + name + ' is in its cooldown');
            return;
        }
        if (resetInProgress.has(name)) return;
        resetInProgress.add(name);
        try {
            await this.sendTemporaryPassword(name, email);
        } finally {
            resetInProgress.delete(name);
        }
    }

    async sendTemporaryPassword(name, email) {
        const stored = await DBLogic.getUserEmail(name);
        if (!stored || stored.toLowerCase() !== email.toLowerCase()) {
            console.info('Forgot password: no match for ' + name);
            return;
        }
        const tempPassword = makeTempPassword();
        // Stored the way a login sends it: the clients hash sha1(username +
        // password) (hex) before encrypting it, and that's what gets bcrypted.
        const loginValue = crypto.createHash('sha1').update(name + tempPassword).digest('hex');
        const resetHash = await bcrypt.hash(loginValue, BCRYPT_SALT_ROUNDS);
        // How long it can confirm the reset.
        const configured = MainConfig?.password_reset_expiry_hours;
        const resetHours = typeof configured === 'number' && configured > 0 ? configured : DEFAULT_RESET_EXPIRY_HOURS;
        const serverName = MainConfig?.server_name || 'Land of Mana';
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
        // (not sent: nothing stored, nothing changes)
        if (!(await sendMail(stored, serverName + ' - your temporary password', text))) return;
        resetByName.set(name, Date.now());
        loginFailures.delete(loginKey({ connection: this.connection, name }));
        await DBLogic.setUserFields(name, {
            resetHash,
            resetExpires: String(Date.now() + resetHours * 3600 * 1000)
        });
        console.info('Forgot password: temporary password sent for ' + name);
    }

    // Settings window (both clients, once logged in): [email], '' to remove it.
    // Answers 'emailupdated', or 'invalidemail' / 'emailfail'. The e-mail is what
    // the forgot-password window checks against.
    async handleUpdateEmail(message) {
        if (!this.requirePasswordSession('change your e-mail', 'emailfail')) return;
        const email = optionalText(message[0]);
        if (email !== '' && !Utils.checkInputEmail(email)) {
            this.sendError('invalidemail');
            return;
        }
        try {
            await DBLogic.setUserEmail(this.name, email);
        } catch (err) {
            console.error('handleUpdateEmail ' + this.name + ': ' + err);
            this.sendError('emailfail');
            return;
        }
        this.email = email;
        console.info('E-mail updated: ' + this.name);
        this.sendError('emailupdated');
    }

    // [username, password]: deletes this account. The connection closes afterwards.
    async handleRemoveUser(message) {
        // The next save of a character in game would bring part of it back.
        if (this.isInAnyWorld() || this.isEnteringWorld()) {
            this.sendError('removed_user_fail');
            return;
        }
        this.moveTo(SessionState.REMOVING);
        let answer = 'servererror';
        try {
            answer = await this.removeAccount(unwrapPassword(message[1]));
        } catch (err) {
            console.error('handleRemoveUser ' + this.name + ': ' + ((err && err.stack) || err));
        }
        this.sendError(answer);
        this.connection.close();
    }

    // SECURITY: the password is checked, even after a remembered login. Not after
    // a CrazyGames login: those accounts have no password their player knows, and
    // the CrazyGames sign-in is fresh proof.
    async removeAccount(hash) {
        const account = await DBLogic.loadUserInfo(this.name);
        if (!account) return 'servererror';
        const credential =
            this.authMethod === 'crazygames' ? { method: 'crazygames' } : { method: 'password', hash, legacyHashes: null };
        const { hash: storedHash, salt } = account;
        if (!(await this.checkCredential({ hash: storedHash, salt }, credential))) return 'removed_user_fail';

        const playerNames = (account.players || []).filter(Boolean);
        await DBLogic.deleteAccount(this.name, playerNames);
        console.info('Account deleted: ' + this.name);
        // Free the deleted characters' guild places (and any leadership)
        // straight away on every online world.
        if (playerNames.length > 0) {
            for (const wh of worldHandlers)
                if (wh.world && wh.game_server) wh.send([Types.UserMessages.UW_PLAYERS_DELETED, playerNames]);
        }
        return 'removed_user_ok';
    }
}

export default AccountHandler;
