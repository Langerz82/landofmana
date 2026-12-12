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

/* global require, module, log, DBLogic, DBH, MainConfig */

import crypto from 'crypto';
import bcrypt from 'bcrypt';
import CryptoJS from 'crypto-js';

import UserMessages from './usermessage.js';
import { checkWithReason, logRejectedPacket } from './rejectlog.js';
// FIX: same missing-import pattern fixed in format.js and worldhandler.js
// -- Types (used throughout this file's listener/handlers, e.g.
// Types.UserMessages.CU_CREATE_USER) and Utils (Utils.sanitize/btoa/
// checkInputName) were referenced with no import, relying on
// global.Types/global.Utils having already been set by common.js by the
// time any of these runtime handlers fire. Safe in practice for the same
// reason as worldhandler.js (nothing here runs at module-load time), but
// still a hidden dependency on main.js's import order for no reason, since
// both are static, non-circular exports from common.js.
import { Types, Utils } from './common.js';
import { mailConfigured, sendMail } from './mailer.js';
import { createInvite, redeemInvite, inviteRewardGems } from './invites.js';

// FIX: added for checkUser()'s password-hash comparison below -- plain
// `!==` on a hash string short-circuits on the first mismatched character,
// a timing side channel against a real auth boundary. Not added to the
// shared Utils (shared/js/utils.js) since that file is also bundled into
// the browser client, where Node's `crypto` module isn't available.
function safeCompare(a, b) {
    const bufA = Buffer.from(String(a), 'utf8');
    const bufB = Buffer.from(String(b), 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

// FIX: handleCreateUser() and checkUser() used to run AES-decrypt +
// JSON.parse on the client-supplied password blob outside any try -- a
// garbage blob threw ("Malformed UTF-8 data" / "Unexpected end of JSON
// input") and the client was left hanging with no reply. Returns the
// password string, or null if it can't be decoded.
// The name(s) a renamed account's password may have been hashed with: the
// stored old name, and the same with HTML entities decoded (old builds
// HTML-escaped usernames when saving them, but the client hashed what was typed).
function legacyNameCandidates(legacyName) {
    const name = String(legacyName);
    const decoded = name
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;|&#34;/g, '"')
        .replace(/&#39;|&#x27;/g, "'")
        .replace(/&amp;/g, '&');
    return decoded === name ? [name] : [name, decoded];
}

function decryptPassword(hash, challenge) {
    try {
        const bytes = CryptoJS.AES.decrypt(hash, challenge);
        const value = JSON.parse(bytes.toString(CryptoJS.enc.Utf8));
        return typeof value === 'string' && value.length > 0 ? value : null;
    } catch (e) {
        return null;
    }
}

// FIX: password attempts were only limited per connection
// (this.passwordTries), so a script could simply reconnect to reset the
// counter and guess forever. Failed logins are now also counted per
// (IP address, username) pair across connections; after LOGIN_FAIL_LIMIT
// failures within LOGIN_FAIL_WINDOW_MS that pair is refused until the window
// expires. Keyed on the pair (not the username alone) so a third party
// can't lock a real player out of their own account.
// Forgot-password window: last request time per username and recent request
// times per IP address, so one account can't be reset over and over and one
// address can't reset many accounts (handleForgotPassword). In memory only --
// a restart clears it, which is fine for a cooldown.
const resetByName = new Map();
const resetByIp = new Map();
const RESET_IP_LIMIT = 5;
const RESET_IP_WINDOW_MS = 60 * 60 * 1000;

// 8 characters, letters and digits that can't be confused with each other
// (no 0/O, 1/l/I) -- the temporary password e-mailed by handleForgotPassword.
const TEMP_PASSWORD_CHARS =
    'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
function makeTempPassword() {
    let pw = '';
    for (let i = 0; i < 8; i++)
        pw += TEMP_PASSWORD_CHARS[crypto.randomInt(TEMP_PASSWORD_CHARS.length)];
    return pw;
}

// PLAY AS GUEST: guest usernames are "guest" + 8 lowercase letters/digits,
// made up by the client (handleCreateGuest). New guest accounts are limited
// per IP address (MainConfig.max_guests_per_ip_per_hour, default 5) so a
// script can't fill the database with them. In memory only, like the other
// limits in this file.
const GUEST_NAME_RE = /^guest[a-z0-9]{8}$/;
const GUEST_WINDOW_MS = 60 * 60 * 1000;
const guestsByIp = new Map(); // ip -> [creation times]

function guestLimit() {
    const v =
        typeof MainConfig !== 'undefined' && MainConfig
            ? MainConfig.max_guests_per_ip_per_hour
            : undefined;
    return typeof v === 'number' ? v : 5;
}

// True (and the creation counted) if this IP may make another guest account now.
function allowGuestFrom(ip) {
    const now = Date.now();
    const times = (guestsByIp.get(ip) || []).filter(
        (t) => now - t < GUEST_WINDOW_MS
    );
    if (times.length >= guestLimit()) {
        guestsByIp.set(ip, times);
        return false;
    }
    times.push(now);
    guestsByIp.set(ip, times);
    return true;
}

const LOGIN_FAIL_LIMIT = 10;
const LOGIN_FAIL_WINDOW_MS = 15 * 60 * 1000;
const loginFailures = new Map(); // "ip|username" -> { count, first }

function loginKey(user) {
    const sock = user.connection && user.connection._connection;
    return (sock && sock.remoteAddress ? sock.remoteAddress : '') + '|' + user.name;
}

function isLoginBlocked(key) {
    const rec = loginFailures.get(key);
    if (!rec) return false;
    if (Date.now() - rec.first > LOGIN_FAIL_WINDOW_MS) {
        loginFailures.delete(key);
        return false;
    }
    return rec.count >= LOGIN_FAIL_LIMIT;
}

function recordLoginFailure(key) {
    const now = Date.now();
    const rec = loginFailures.get(key);
    if (!rec || now - rec.first > LOGIN_FAIL_WINDOW_MS) {
        loginFailures.set(key, { count: 1, first: now });
    } else {
        rec.count++;
    }
}

// Drop expired entries so the map can't grow without bound.
setInterval(() => {
    const now = Date.now();
    for (const [key, rec] of loginFailures) {
        if (now - rec.first > LOGIN_FAIL_WINDOW_MS) loginFailures.delete(key);
    }
    for (const [ip, times] of guestsByIp) {
        if (!times.some((t) => now - t < GUEST_WINDOW_MS)) guestsByIp.delete(ip);
    }
    for (const [ip, times] of accountsByIp) {
        if (!times.some((t) => now - t < GUEST_WINDOW_MS)) accountsByIp.delete(ip);
    }
}, 5 * 60 * 1000).unref();

// SECURITY: full accounts had no per-address limit (guests did). Each new
// account is a bcrypt hash (deliberately slow, on this single process) and
// 2,000 free gems, so a script could farm gems or load the CPU just by
// reconnecting. "max_accounts_per_ip_per_hour" in config.json, default 10
// (kept above the guest default because schools and families share one
// address).
const accountsByIp = new Map(); // ip -> [creation times]
function allowAccountFrom(ip) {
    const v =
        typeof MainConfig !== 'undefined' && MainConfig
            ? MainConfig.max_accounts_per_ip_per_hour
            : undefined;
    const limit = typeof v === 'number' ? v : 10;
    const now = Date.now();
    const times = (accountsByIp.get(ip) || []).filter(
        (t) => now - t < GUEST_WINDOW_MS
    );
    accountsByIp.set(ip, times);
    return times.length < limit;
}
// Counted only once an account really exists, so retrying taken names does
// not use up the allowance.
export function recordAccountFrom(ip) {
    const times = accountsByIp.get(ip) || [];
    times.push(Date.now());
    accountsByIp.set(ip, times);
}

// FIX: nothing limited how many characters one account could create.
// Matches format.js's maxPlayersPerUser (CU_LOGIN_PLAYER's index bound).
const MAX_PLAYERS_PER_USER = 20;

const isDebug = () => !!(global.MainConfig && global.MainConfig.debug);

// NOTE: DBLogic, users, and worldHandlers are still referenced as bare
// globals below (e.g. DBLogic.createUser, users.has, worldHandlers.length)
// -- same reasoning as the equivalent note in worldhandler.js: these are
// mutable runtime state owned by main.js (global.DBLogic = null /
// global.users = new Map() / global.worldHandlers = [], populated as the
// app starts up and connections come in), and main.js is this file's own
// importer, so pulling them in via import would be a real circular
// dependency rather than a missing static import. Left as-is. (DBLogic is
// the account/player business-logic layer -- see database/databaselogic.js -- every
// call that used to go to DBH directly, for account creation/removal/login,
// player creation, and simple data operations like savePassword, now goes
// through DBLogic instead, which is the only thing that still talks to the
// DBH global.)

// FIX: bcrypt was already imported into this file but never actually
// called anywhere -- passwords were hashed with a single round of salted
// SHA-1, a fast general-purpose hash with no configurable work factor and
// trivially brute-forceable at billions of guesses/sec on commodity GPU
// hardware if a DB dump ever leaked. New accounts (handleCreateUser below)
// and password resets (main.js's changePassword) now hash with bcrypt
// instead, and checkUser() transparently upgrades existing legacy accounts
// to bcrypt on their next successful login. 10 rounds is bcrypt's own
// documented reasonable-default cost factor as of this writing.
const BCRYPT_SALT_ROUNDS = 10;

// Remember-me tokens (handleMakeLoginToken / handleLoginToken): 32 random
// bytes as hex, valid for LOGIN_TOKEN_TTL from their last use.
const LOGIN_TOKEN_TTL = 60 * 24 * 60 * 60; // seconds
const LOGIN_TOKEN_RE = /^[0-9a-f]{64}$/;
const tokenHash = (token) => crypto.createHash('sha256').update(token).digest('hex');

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

    toString() {
        return this.toArray().join(',');
    }
}

class User {
    // Assuming `cls` is still available globally or via require
    constructor(main, connection) {
        const self = this;

        this.main = main;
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
        this.looks = new Uint8Array(AppearanceData.Data.length);
        this.looks[0] = 1;
        this.looks[50] = 1;
        this.looks[77] = 1;
        this.looks[151] = 1;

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

        this.listener = function (message) {
            if (isDebug()) console.info('recv[0]=' + message);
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
                self.connection.close(
                    'Invalid value ' + action + ' packet format: ' + message
                );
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
            }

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

    endAuthAttempt() {
        this.authPending = false;
    }

    onClose() {
        console.info('onClose - called');
        clearTimeout(this.disconnectTimeout);

        console.warn('User.onClose - called.');

        if (this.hasLoggedIn) {
            users.delete(this.name);
        }
        // FIX: `delete this;` is a no-op -- delete only removes properties from
        // an object via a property reference; `this` itself isn't a deletable
        // binding, so this line never did anything. Removed.
    }

    send(message) {
        this.connection.send(message);
    }

    sendWorld(message) {
        this.worldConnection.send(message);
    }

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

            if (!allowAccountFrom(self.remoteIp())) {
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
        if (inGame) {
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

        bcrypt.hash(decrypt, BCRYPT_SALT_ROUNDS, (err, bcryptHash) => {
            if (err) {
                console.error('handleUpgradeGuest - bcrypt.hash failed: ' + err.message);
                send('upgradefail');
                return;
            }
            const oldName = this.name;
            DBLogic.upgradeGuest(this, newName, bcryptHash, email, (code) => {
                if (code) {
                    send(code);
                    return;
                }
                if (users.get(oldName) === this) users.delete(oldName);
                users.set(newName, this);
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

    // This connection's IP address ('' if unknown).
    remoteIp() {
        const sock = this.connection && this.connection._connection;
        return sock && sock.remoteAddress ? String(sock.remoteAddress) : '';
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

    handleLoginUser(message) {
        if (!this.canStartAuth()) return;
        let name = Utils.sanitize(message[0]);
        let hash = Utils.sanitize(message[1]);
        hash = Utils.btoa(hash);
        // Renamed accounts only (see checkUser): the password hashed with the
        // old name(s), wrapped the same way as `hash`.
        this.legacyHashes = Array.isArray(message[2])
            ? message[2].slice(0, 2).map((h) => Utils.btoa(Utils.sanitize(h)))
            : null;

        console.info('Starting Client/Server Handshake');

        this.name = name.substr(0, 16).trim().toLowerCase();

        console.info('self.name=' + this.name);
        try {
            // Validate the username
            // FIX: `Types.UserMessages.SC_ERROR` doesn't exist anywhere in
            // shared/js/gametypes.js's UserMessages enum (only UC_ERROR does --
            // see the identical `Types.UserMessages.UC_ERROR` sends immediately
            // below this and throughout this file/handleCreateUser above). Since
            // `Types.UserMessages.SC_ERROR` reads as `undefined`, this was
            // sending `[undefined, "invalidname"]` to the client on an invalid
            // login username instead of a real UC_ERROR packet -- the client had
            // no defined message type to route that to, so the rejection was
            // silently lost instead of showing the user why their login failed.
            if (!Utils.checkInputName(this.name)) {
                this.connection.send([
                    Types.UserMessages.UC_ERROR,
                    'invalidname'
                ]);
                return;
            }
            if (users.has(this.name)) {
                this.connection.send([Types.UserMessages.UC_ERROR, 'loggedin']);
                this.connection.close('user logged in.');
                return;
            }
            if (isLoginBlocked(loginKey(this))) {
                this.connection.send([
                    Types.UserMessages.UC_ERROR,
                    'invalidlogin',
                    0
                ]);
                this.connection.close('Too many failed logins: ' + this.name);
                return;
            }

            this.hash = hash;
            this.loggedInDate = Date.now();
            this.authPending = true;
            DBLogic.loadUser(this);
        } catch (e) {
            console.info('message=' + e.message);
            console.info('stack=' + e.stack);
        }
    }

    // CONTINUE on the clients' start screen: [username, token], a remember-me
    // token from handleMakeLoginToken instead of the password. Same checks as
    // handleLoginUser; a token that's unknown, expired, revoked or for another
    // account is answered 'invalidtoken' (and counts as a failed login), and
    // the client falls back to the login form.
    handleLoginToken(message) {
        if (!this.canStartAuth()) return;
        const name = Utils.sanitize(message[0]).substr(0, 16).trim().toLowerCase();
        const token = String(message[1]);
        if (!Utils.checkInputName(name) || !LOGIN_TOKEN_RE.test(token)) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'invalidtoken']);
            return;
        }
        this.name = name;
        if (users.has(this.name)) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'loggedin']);
            this.connection.close('user logged in.');
            return;
        }
        if (isLoginBlocked(loginKey(this))) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'invalidlogin', 0]);
            this.connection.close('Too many failed logins: ' + this.name);
            return;
        }
        this.authPending = true;
        DBH.useLoginToken(name, tokenHash(token), LOGIN_TOKEN_TTL, (ok) => {
            if (!ok) {
                this.endAuthAttempt();
                recordLoginFailure(loginKey(this));
                console.info('Token login refused: ' + name);
                this.connection.send([Types.UserMessages.UC_ERROR, 'invalidtoken']);
                return;
            }
            // checkUser() skips the password check for this connection (it
            // still applies bans and the already-logged-in checks).
            this.tokenVerified = true;
            this.hash = '';
            this.legacyHashes = null;
            this.loggedInDate = Date.now();
            console.info('Token login: ' + name);
            DBLogic.loadUser(this);
        });
    }

    // "Remember" ticked on a login or new account (non-guest accounts only --
    // guests are remembered by their device-made password): makes a
    // remember-me token. Answered 'logintoken' [token]; nothing if it fails.
    handleMakeLoginToken() {
        if (this.isGuest || !this.name || this.madeLoginToken) return;
        this.madeLoginToken = true; // one per connection
        const token = crypto.randomBytes(32).toString('hex');
        DBH.saveLoginToken(this.name, tokenHash(token), LOGIN_TOKEN_TTL, (ok) => {
            if (ok) this.connection.send([Types.UserMessages.UC_ERROR, 'logintoken', token]);
        });
    }

    // Change-password window (both clients, on the character-select screen):
    // [newHash], the new password wrapped like a login's. Only reaches here once this
    // connection has logged in (see the listener: it's dispatched after the
    // `loadedUser` check), so the account is this.name and the old password isn't
    // asked for again. Answers 'passwordChanged' or 'passwordfail'.
    handleChangePassword(message) {
        const newHash = Utils.btoa(Utils.sanitize(message[0]));
        const newPassword = decryptPassword(newHash, this.hashChallenge);
        if (newPassword === null || !this.name) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'passwordfail']);
            return;
        }
        bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS, (err, bcryptHash) => {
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

        DBLogic.getUserEmail(name, (stored) => {
            if (!stored || stored.toLowerCase() !== email.toLowerCase()) {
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
                    console.error(
                        'handleForgotPassword - bcrypt.hash failed: ' + err.message
                    );
                    return;
                }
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
                    'Log in with it, then choose a new password with the PASSWORD ' +
                    'button on the character screen. Your old password no longer works.\n\n' +
                    'If you did not ask for this, log in with the temporary password ' +
                    'and change it.\n';
                sendMail(
                    stored,
                    serverName + ' - your temporary password',
                    text,
                    (ok) => {
                        if (!ok) return; // keep the old password
                        resetByName.set(name, Date.now());
                        DBLogic.savePassword(name, bcryptHash, '');
                        DBLogic.revokeLoginTokens(name);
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
            if (inGame) {
                self.connection.send([
                    Types.UserMessages.UC_ERROR,
                    'removed_user_fail'
                ]);
                return;
            }

            self.hash = hash;

            DBLogic.removeUser(self);
        } catch (e) {
            console.info('message=' + e.message);
            console.info('stack=' + e.stack);
        }
    }

    // FIX: password verification now has to support bcrypt (see the FIX
    // comment on BCRYPT_SALT_ROUNDS / handleCreateUser below for why), and
    // bcrypt.compare() is inherently async -- there's no synchronous
    // constant-time bcrypt check available. That means checkUser() itself can
    // no longer synchronously `return true/false` the way it used to; both
    // call sites (redis.js's removeUser() and loadUser()) now pass a
    // `callback(matched)` instead of branching on this method's return value.
    checkUser(db_user, skip_logged_in = false, callback) {
        const curTime = Date.now();
        const done = (result) => {
            this.endAuthAttempt();
            if (callback) callback(result);
        };

        // FIX: db_user.* fields come from Redis hgetall(), which always returns
        // strings. "+" on two strings concatenates instead of summing -- e.g.
        // "1700000000000" + "3600000" produced a ~20-digit number, so any real
        // ban (non-empty banDuration) computed an expiry astronomically larger
        // than curTime, making the ban effectively permanent. Only "worked" by
        // coincidence because createUser seeds banDuration as ''.
        const banTime =
            parseInt(db_user.banTime, 10) + parseInt(db_user.banDuration, 10);
        if (banTime > curTime) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'ban']);
            this.connection.close(
                'Closing connection to: ' +
                    (this.currentPlayer ? this.currentPlayer.name : this.name)
            );
            done(false);
            return;
        }

        // FIX: redis.js only ever stores/loads a "membership" field (see
        // loadUser()/createUser() in redis.js) -- "membershipTime" is never set
        // anywhere, so this was always undefined and membership could never
        // activate. The earlier fix here addressed the `this` vs `user` typo but
        // missed that the field name itself was wrong too.
        if (db_user.membership > curTime) {
            this.membership = true;
        }

        // Check Password
        const decrypt = decryptPassword(this.hash, this.hashChallenge);

        const finishCheck = (passwordMatches) => {
            if (!passwordMatches) {
                recordLoginFailure(loginKey(this));
                // FIX: was hardcoded `> 3`, which (since it fires strictly *after* the increment)
                // actually allowed 4 wrong attempts before closing, not 3 as the old comment above
                // this.passwordTries claimed. Made configurable via MainConfig.max_password_attempts
                // (defaults to 3) and switched to the same "triesRemaining reaches 0" shape as
                // usernameTries above/DatabaseHandler.createUser in redis.js, so a configured value of
                // 3 means exactly 3 real attempts before lockout. Also now tells the client how many
                // attempts remain (data[1]) so it can show that instead of just "incorrect".
                //
                // FIX: was `MainConfig.max_password_attempts || 3`, which also falls back to 3 for an
                // explicit `0` (0 is falsy in JS) - meaning an admin who deliberately configured "no
                // retries, lock out immediately" would silently get 3 retries instead. Check for
                // "unset" with typeof so 0 is honored as a real value and only a missing/non-numeric
                // config key falls back to the default.
                const configuredMaxPasswordAttempts =
                    typeof MainConfig !== 'undefined' && MainConfig
                        ? MainConfig.max_password_attempts
                        : undefined;
                const maxAttempts =
                    typeof configuredMaxPasswordAttempts === 'number'
                        ? configuredMaxPasswordAttempts
                        : 3;
                const triesRemaining = maxAttempts - ++this.passwordTries;

                if (triesRemaining <= 0) {
                    this.connection.send([
                        Types.UserMessages.UC_ERROR,
                        'invalidlogin',
                        0
                    ]);
                    this.connection.close('Wrong Password: ' + this.name);
                } else {
                    this.connection.send([
                        Types.UserMessages.UC_ERROR,
                        'invalidlogin',
                        triesRemaining
                    ]);
                }
                done(false);
                return;
            }

            loginFailures.delete(loginKey(this));
            console.info('LOGIN: ' + this.name);
            // FIX: `skip_logged_in` was accepted as a parameter but never actually
            // read anywhere in this method -- dead. removeUser() (redis.js) calls
            // checkUser(db_user, true, callback) specifically to skip this
            // "already logged in" rejection, because a user requesting account
            // deletion is necessarily already logged in (that's the only way
            // they'd have an authenticated connection to send CU_REMOVE_USER
            // from) -- that's an expected, legitimate state there, not a
            // duplicate-login attempt. Without honoring the flag, a correct
            // password on account removal still got rejected here with "loggedin"
            // and removeUser() reported that back to the client as
            // removed_user_fail, even though the password check itself passed.
            if (!skip_logged_in) {
                if (users.has(this.name)) {
                    this.connection.send([
                        Types.UserMessages.UC_ERROR,
                        'loggedin'
                    ]);
                    done(false);
                    return;
                }

                for (const wh of worldHandlers) {
                    // FIX: loggedInUsers is a Map (see worldhandler.js), not a plain
                    // object -- hasOwnProperty() checks for an own JS property on the Map
                    // object itself, not an entry in the Map's storage, so this always
                    // returned false. The duplicate-login-across-worlds guard was dead.
                    if (wh.loggedInUsers.has(this.name)) {
                        this.connection.send([
                            Types.UserMessages.UC_ERROR,
                            'loggedin'
                        ]);
                        done(false);
                        return;
                    }
                }

                users.set(this.name, this);
                this.hasLoggedIn = true;
            }

            done(true);
        };

        // RENAMED ACCOUNTS (name cleanup, database/redis/migration.js
        // sanitizeNames): the stored password was hashed by the client with
        // the OLD username, kept in "legacy_name". The first login after the
        // rename:
        //  1. tries the password as normal (a password reset since then
        //     already uses the new name) -- a match just clears legacy_name;
        //  2. otherwise answers 'legacyname' + the old name(s), NOT counted as
        //     a failed attempt; the client re-sends the login with the same
        //     password also hashed with those names (this.legacyHashes);
        //  3. a legacy hash that matches proves the password: it's re-saved
        //     for the new name and legacy_name is cleared. No match counts as
        //     a wrong password, as usual.
        // Logged in with a remember-me token (handleLoginToken already checked it).
        if (this.tokenVerified) {
            finishCheck(true);
            return;
        }

        if (decrypt !== null && db_user.legacy_name) {
            const candidates = legacyNameCandidates(db_user.legacy_name);
            const clearLegacy = () => DBLogic.clearUserFields(this.name, ['legacy_name']);

            if (!this.legacyHashes) {
                this.verifyStoredPassword(decrypt, db_user, false, (matched) => {
                    if (matched) {
                        clearLegacy();
                        finishCheck(true);
                        return;
                    }
                    this.connection.send([
                        Types.UserMessages.UC_ERROR,
                        'legacyname',
                        ...candidates
                    ]);
                    done(false);
                });
                return;
            }

            const tryLegacy = (i) => {
                if (i >= this.legacyHashes.length) {
                    finishCheck(false);
                    return;
                }
                const legacyDecrypt = decryptPassword(this.legacyHashes[i], this.hashChallenge);
                if (legacyDecrypt === null) {
                    tryLegacy(i + 1);
                    return;
                }
                this.verifyStoredPassword(legacyDecrypt, db_user, false, (matched) => {
                    if (!matched) {
                        tryLegacy(i + 1);
                        return;
                    }
                    bcrypt.hash(decrypt, BCRYPT_SALT_ROUNDS, (err, newHash) => {
                        if (err) {
                            console.error('checkUser - legacy re-hash failed: ' + err.message);
                            finishCheck(false);
                            return;
                        }
                        console.info('checkUser: password moved to the new username for ' + this.name);
                        DBLogic.savePassword(this.name, newHash, '');
                        clearLegacy();
                        finishCheck(true);
                    });
                });
            };
            tryLegacy(0);
            return;
        }

        // FIX: accounts can now be stored as either the legacy sha1(password +
        // salt) or a bcrypt hash (see BCRYPT_SALT_ROUNDS / handleCreateUser
        // below) -- bcrypt hashes always start with "$2a$"/"$2b$"/"$2y$", which
        // a hex sha1 digest never does, so that prefix reliably tells the two
        // formats apart without needing a separate schema-version field.
        if (decrypt === null) {
            finishCheck(false);
            return;
        }

        const isBcryptHash =
            typeof db_user.hash === 'string' &&
            /^\$2[aby]\$/.test(db_user.hash);
        if (isBcryptHash) {
            bcrypt.compare(decrypt, db_user.hash, (err, match) => {
                if (err) {
                    console.error(
                        'checkUser - bcrypt.compare failed: ' + err.message
                    );
                    finishCheck(false);
                    return;
                }
                finishCheck(match);
            });
        } else {
            const hash = crypto
                .createHash('sha1')
                .update(decrypt + db_user.salt)
                .digest('hex');
            // SECURITY: used to log both the computed and the stored password
            // hash here. Never log password hashes -- only which path ran.
            console.info('checkUser: legacy sha1 password check for ' + this.name);
            // FIX: plain `!==` on a stored password hash short-circuits on the
            // first mismatched character -- a timing side channel against a value
            // that gates authentication. Compare in constant time instead.
            const matched = safeCompare(hash, db_user.hash);
            if (matched) {
                // Successful login on a legacy sha1+salt account -- transparently
                // upgrade it to bcrypt now that we have the plaintext password in
                // hand (it's never stored, only ever used in-memory for this one
                // comparison). Fire-and-forget: a failure here just means the
                // account stays on the legacy format and gets another upgrade
                // attempt on its next login, it doesn't block this one.
                bcrypt.hash(decrypt, BCRYPT_SALT_ROUNDS, (err, newHash) => {
                    if (err) {
                        console.error(
                            'checkUser - bcrypt upgrade hash failed: ' +
                                err.message
                        );
                        return;
                    }
                    DBLogic.savePassword(this.name, newHash, '');
                });
            }
            finishCheck(matched);
        }
    }

    // Plain password check against the stored hash (bcrypt, or the legacy
    // sha1(password + salt) format), without the login bookkeeping:
    // callback(matched). Used by checkUser's renamed-account path; upgrade:
    // re-save a matching legacy sha1 hash as bcrypt (as a normal login does).
    verifyStoredPassword(decrypt, db_user, upgrade, callback) {
        if (typeof db_user.hash === 'string' && /^\$2[aby]\$/.test(db_user.hash)) {
            bcrypt.compare(decrypt, db_user.hash, (err, match) => {
                if (err) console.error('verifyStoredPassword - bcrypt.compare failed: ' + err.message);
                callback(!err && match);
            });
            return;
        }
        const hash = crypto.createHash('sha1').update(decrypt + (db_user.salt || '')).digest('hex');
        const matched = typeof db_user.hash === 'string' && safeCompare(hash, db_user.hash);
        if (matched && upgrade) {
            bcrypt.hash(decrypt, BCRYPT_SALT_ROUNDS, (err, newHash) => {
                if (!err) DBLogic.savePassword(this.name, newHash, '');
            });
        }
        callback(matched);
    }

    // One-time account notices (DBLogic.loadUserData), sent once after a
    // successful login and then removed from the account.
    sendNotices() {
        if (!Array.isArray(this.notices) || this.notices.length === 0) return;
        this.connection.send([Types.UserMessages.UC_NOTICE, ...this.notices]);
        DBLogic.clearUserFields(this.name, ['notices']);
        this.notices = [];
    }

    sendPlayers(db_players) {
        this.loadedUser = true;
        // The account's e-mail for the clients' settings window (set by
        // DBLogic.loadUserData on login, or handleCreateUser for a new account).
        this.connection.send([
            Types.UserMessages.UC_USER_INFO,
            this.email || '',
            this.isGuest ? 1 : 0,
            // Gems for each friend who joins from an invite (invites.js), for
            // the invite window's text.
            inviteRewardGems()
        ]);
        this.sendNotices();
        if (!Array.isArray(db_players)) {
            this.connection.send([Types.UserMessages.UC_PLAYER_SUM, '0']);
            return;
        }

        const sendMsg = [Types.UserMessages.UC_PLAYER_SUM, db_players.length];
        for (let i = 0; i < db_players.length; ++i) {
            const dbp = db_players[i];
            const playerSum = new PlayerSummary(i, dbp);
            this.players.push(playerSum);
            sendMsg.push(...playerSum.toArray());
        }
        this.connection.send(sendMsg);
    }

    handleCreatePlayer(message) {
        const self = this;
        const worldIndex = parseInt(message[0]);
        let name = Utils.sanitize(message[1]);

        const worldHandler = this.getWorldHandler(worldIndex);

        const tmpPlayer = { name };

        console.info('Starting Client/Server Handshake');

        tmpPlayer.name = tmpPlayer.name.substr(0, 16).trim();

        if (!Utils.checkInputName(tmpPlayer.name)) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'invalidname']); // Fixed: was `user.`
            return;
        }

        if (this.players.length >= MAX_PLAYERS_PER_USER) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'maxplayers']);
            return;
        }

        // FIX: the world was only checked inside the createPlayer callback,
        // after the name had already been reserved and the player record
        // written -- a bad world index left a character that was never added
        // to the account, and its name could not be used again.
        if (!worldHandler) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'noworldhandler']);
            return;
        }

        // FIX: players.length only grows when the database answers, so several
        // create packets sent at once all passed the MAX_PLAYERS_PER_USER
        // check. One create at a time; after a successful one this connection
        // is on its way into the world, so it stays blocked.
        if (this.createPlayerPending) return;
        this.createPlayerPending = true;

        const db_player = {
            name: tmpPlayer.name,
            map: 0,
            exp: 0,
            colors: [0, 0],
            sprites: [0, 0]
        };

        // FIX (character theft): the summary used to be pushed onto
        // this.players right here, BEFORE the database confirmed the name
        // was free -- and never removed when it wasn't. Creating a character
        // with an existing player's name failed with "playerexists" but left
        // that name in this account's list, and CU_LOGIN_PLAYER with its
        // index then loaded the other player's character (and the next save
        // added it to this account for good). Only add it once creation has
        // actually succeeded (see the callback below).

        console.info('self.player.name=' + db_player.name);

        try {
            DBLogic.createPlayer(db_player.name, (playername, res) => {
                // FIX: getWorldHandler() can return null (worldIndex out of the
                // *currently connected* worldHandlers range -- format.js only
                // validates against the static maxWorldCount, not the live
                // connected-world count). That null wasn't checked here, unlike the
                // equivalent loginPlayer() path just below, which does guard it.
                // Once this async DB callback fired, `worldHandler.createPlayerToWorld`
                // threw an uncaught TypeError instead of reporting a clean error to
                // the client.
                if (!worldHandler) {
                    self.connection.send([
                        Types.UserMessages.UC_ERROR,
                        'noworldhandler'
                    ]);
                    return;
                }
                if (res) {
                    self.players.push(
                        new PlayerSummary(self.players.length, db_player)
                    );
                    worldHandler.createPlayerToWorld(
                        self,
                        self.name,
                        playername
                    );
                } else {
                    self.createPlayerPending = false;
                    self.connection.send([
                        Types.UserMessages.UC_ERROR,
                        'playerexists'
                    ]);
                }
            });
        } catch (e) {
            console.info('message=' + e.message);
            console.info('stack=' + e.stack);
        }
    }

    handleLoginPlayer(message) {
        console.info('user.handleLoginPlayer - called.');
        const worldIndex = parseInt(message[0]);
        const playerIndex = parseInt(message[1]);

        if (playerIndex < 0 || playerIndex >= this.players.length) return false;

        const user = users.get(this.name);
        if (user) {
            const elapsedTime = Date.now() - user.loggedInDate;
            console.info(
                'user.handleLoginPlayer - elapsedTime: ' + elapsedTime
            );
            if (elapsedTime > 60000) {
                this.connection.send([Types.UserMessages.UC_ERROR, 'timeout']);
                this.connection.close('user elapsed time');
                return;
            }
        } else {
            this.connection.send([Types.UserMessages.UC_ERROR, 'loggedin']);
            this.connection.close('user logged in.');
            return;
        }

        this.loginPlayer(worldIndex, this.players[playerIndex]);
    }

    getWorldHandler(worldIndex) {
        if (worldIndex < 0 || worldIndex >= worldHandlers.length) {
            console.info('getWorldHandler - worldIndex out of range.');
            return null;
        }

        console.info('worldIndex: ' + worldIndex);
        const worldHandler = worldHandlers[worldIndex];
        if (!worldHandler) {
            console.info('No world Handler!');
            this.connection.close('no world handler.');
            return null;
        }
        return worldHandler;
    }

    loginPlayer(worldIndex, playerSummary) {
        console.info('user.loginPlayer - called');
        const worldHandler = this.getWorldHandler(worldIndex);

        const playerName = playerSummary.name;
        this.playerName = playerName;

        if (!worldHandler) {
            console.info('No world Handler!');
            return true;
        }

        // FIX (defense in depth for the character-theft bug): nothing checked
        // that the character being loaded belongs to this account --
        // redis.loadPlayerInfo() loads p:<name> for whoever asks. Only send a
        // character to the world if it's in this account's saved player list.
        DBLogic.userOwnsPlayer(this.name, playerName, (owned) => {
            if (!owned) {
                console.warn(
                    'loginPlayer: ' + this.name + ' tried to load player ' +
                        playerName + ' which is not on their account.'
                );
                this.connection.send([Types.UserMessages.UC_ERROR, 'servererror']);
                return;
            }
            worldHandler.sendPlayerToWorld(this, this.name, playerName);
        });
        return true;
    }
}

export default User;
