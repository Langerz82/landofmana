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
// logins, checking a stored account, and the notices sent after login.
// Mixed into User.prototype by user.js.

import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { Types, Utils } from '../core/common.js';
import { MainConfig, DBLogic, worldHandlers, users } from '../core/context.js';
import { findReservation } from '../world/reservations.js';
import {
    safeCompare,
    legacyNameCandidates,
    decryptPassword,
    BCRYPT_SALT_ROUNDS,
    LOGIN_TOKEN_TTL,
    LOGIN_TOKEN_RE,
    tokenHash
} from './security.js';
import {
    loginFailures,
    loginKey,
    isLoginBlocked,
    recordLoginFailure,
    isAccountUnderAttack
} from './limits.js';

class LoginHandler {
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
            // FIX: "already logged in" used to be answered here, before the
            // password was checked, so anyone could find out whether an
            // account was online. checkUser() answers it after the password.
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
        // "Already logged in" is answered by checkUser(), once the token is
        // known to be right (see handleLoginUser).
        if (isLoginBlocked(loginKey(this))) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'invalidlogin', 0]);
            this.connection.close('Too many failed logins: ' + this.name);
            return;
        }
        this.authPending = true;
        DBLogic.useLoginToken(name, tokenHash(token), LOGIN_TOKEN_TTL, (ok) => {
            if (!ok) {
                this.endAuthAttempt();
                recordLoginFailure(loginKey(this));
                console.info('Token login refused: ' + name);
                this.connection.send([Types.UserMessages.UC_ERROR, 'invalidtoken']);
                return;
            }
            // checkUser() skips the password check for this connection (it
            // still applies bans and the already-logged-in checks).
            // SECURITY: tied to this account name and cleared again if the
            // login doesn't complete (User.endAuthAttempt). It used to be a
            // bare flag that was never reset: after a token login for a
            // deleted account failed ('invalidlogin', connection left open),
            // a CU_LOGIN_USER for ANY other username skipped the password.
            this.tokenVerifiedFor = name;
            // A remembered login proves less than the password does (the
            // token sits on the device): see requirePasswordSession().
            this.authMethod = 'token';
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
        DBLogic.saveLoginToken(this.name, tokenHash(token), LOGIN_TOKEN_TTL, (ok) => {
            if (ok) this.connection.send([Types.UserMessages.UC_ERROR, 'logintoken', token]);
        });
    }

    // SECURITY: changing the password or e-mail, linking a CrazyGames
    // account and deleting the account used to be allowed from a
    // remember-me (token) login with no password, so anyone holding a copied
    // token could lock the owner out for good. Returns true if this session
    // may do `what`; otherwise tells the player why (UC_NOTICE, which both
    // clients show in a dialog) followed by `failCode`, a code the clients
    // already handle. Password and CrazyGames logins are allowed (a
    // CrazyGames account has no password its player knows; the CrazyGames
    // sign-in itself is fresh proof).
    requirePasswordSession(what, failCode) {
        if (this.authMethod !== 'token') return true;
        console.info(what + ' refused for a remembered login: ' + this.name);
        this.connection.send([
            Types.UserMessages.UC_NOTICE,
            'For your security, you can\'t ' + what + ' after a remembered login.',
            'Log out, log in again with your password, then try again. ' +
                'Forgot it? Use Forgot password on the login screen.'
        ]);
        if (failCode) this.connection.send([Types.UserMessages.UC_ERROR, failCode]);
        return false;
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

        // PASSWORD RESET (accounthandler.js handleForgotPassword): a reset
        // only stores the e-mailed temporary password as resetHash, with an
        // expiry -- the account's real password is untouched until the
        // temporary one is actually used. So:
        //  - the real password matched: any pending reset is cancelled (the
        //    owner can still get in; a reset someone else asked for dies);
        //  - it didn't, but the unexpired temporary password does: that is
        //    the confirmation -- it becomes the password, remembered devices
        //    are logged out, and the login goes ahead.
        const resetHash =
            typeof db_user.resetHash === 'string' &&
            /^\$2[aby]\$/.test(db_user.resetHash)
                ? db_user.resetHash
                : null;
        const finishCheck = (passwordMatches) => {
            if (passwordMatches) {
                if (resetHash)
                    DBLogic.clearUserFields(this.name, ['resetHash', 'resetExpires']);
                finishPasswordCheck(true);
                return;
            }
            const resetExpires = parseInt(db_user.resetExpires, 10);
            if (!resetHash || decrypt === null || !(resetExpires > Date.now())) {
                finishPasswordCheck(false);
                return;
            }
            bcrypt.compare(decrypt, resetHash, (err, match) => {
                if (err || !match) {
                    finishPasswordCheck(false);
                    return;
                }
                DBLogic.savePassword(this.name, resetHash, '');
                DBLogic.clearUserFields(this.name, ['resetHash', 'resetExpires']);
                DBLogic.revokeLoginTokens(this.name);
                console.info('Password reset confirmed (temporary password used): ' + this.name);
                finishPasswordCheck(true);
            });
        };

        const finishPasswordCheck = (passwordMatches) => {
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

            // Bans are checked once the password is known to be right.
            // FIX: they used to be checked first, so anyone could find out
            // whether an account was banned without its password.
            //
            // FIX: db_user.* fields come from Redis hgetall(), which always returns
            // strings. "+" on two strings concatenates instead of summing -- e.g.
            // "1700000000000" + "3600000" produced a ~20-digit number, so any real
            // ban (non-empty banDuration) computed an expiry astronomically larger
            // than curTime, making the ban effectively permanent. Only "worked" by
            // coincidence because createUser seeds banDuration as ''.
            const banTime =
                parseInt(db_user.banTime, 10) + parseInt(db_user.banDuration, 10);
            // FIX: bans issued on a gameserver (banuser/banplayer) are kept in
            // the userserver-wide ban list (us:userbans), which this check never
            // read -- a banned player's login was accepted here, the gameserver
            // then refused to load them, and the client waited forever.
            const userBanTime = parseInt(db_user.userBanTime, 10);
            if (banTime > curTime || userBanTime > curTime) {
                this.connection.send([Types.UserMessages.UC_ERROR, 'ban']);
                this.connection.close(
                    'Closing connection to: ' +
                        (this.currentPlayer ? this.currentPlayer.name : this.name)
                );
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
                // FIX: the client can disconnect while its password is being
                // checked. Its close handler has already run, so marking the
                // account logged in now would lock it until a restart.
                if (this.connection.isClosed) {
                    done(false);
                    return;
                }
                const held = findReservation(this.name);
                if (users.has(this.name) || (held && held.inGame)) {
                    this.connection.send([
                        Types.UserMessages.UC_ERROR,
                        'loggedin'
                    ]);
                    // The clients expect the connection to close after
                    // 'loggedin' (as the early check did).
                    this.connection.close('user logged in.');
                    done(false);
                    return;
                }

                for (const wh of worldHandlers) {
                    // FIX: loggedInUsers is a Map (see worldhandler.js), not a plain
                    // object -- hasOwnProperty() checks for an own JS property on the Map
                    // object itself, not an entry in the Map's storage, so this always
                    // returned false. The duplicate-login-across-worlds guard was dead.
                    // (unless they only lost the connection: they may go back in)
                    if (wh.loggedInUsers.has(this.name) && !wh.lostPlayers.has(this.name)) {
                        this.connection.send([
                            Types.UserMessages.UC_ERROR,
                            'loggedin'
                        ]);
                        this.connection.close('user logged in.');
                        done(false);
                        return;
                    }
                }

                users.set(this.name, this);
                this.hasLoggedIn = true;
                // Keep them in the world while they pick their character.
                for (const wh of worldHandlers)
                    if (wh.lostPlayers.has(this.name))
                        wh.send([Types.UserMessages.UW_PLAYER_HOLD, this.name]);
            }

            done(true);
        };

        // RENAMED ACCOUNTS (name cleanup, database/redis/migrations/names.js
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
        if (
            this.tokenVerifiedFor &&
            this.tokenVerifiedFor === this.name &&
            !this.forcePasswordCheck
        ) {
            finishCheck(true);
            return;
        }

        // SECURITY: failed logins were only limited per (IP, username), so
        // guesses spread over many addresses were never slowed down. Once an
        // account has had many failures from anywhere (limits.js
        // isAccountUnderAttack), logins to it from addresses it has never
        // logged in from are paused -- refused before the password is even
        // checked, so they reveal nothing. Addresses the owner has used keep
        // working, so an attacker can't lock the owner out this way.
        if (!skip_logged_in && isAccountUnderAttack(this.name)) {
            const known = Array.isArray(db_user.ipAddresses) ? db_user.ipAddresses : [];
            if (!known.includes(this.remoteIp())) {
                console.warn('Login paused (account under attack, new address): ' + this.name);
                this.connection.send([
                    Types.UserMessages.UC_NOTICE,
                    'There have been many failed logins to this account, so logins from ' +
                        'new places are paused for a few minutes.',
                    'Please try again later, or use Forgot password on the login screen.'
                ]);
                this.connection.send([Types.UserMessages.UC_ERROR, 'invalidlogin']);
                this.connection.close('Login paused: ' + this.name);
                done(false);
                return;
            }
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
                    // SECURITY: this answer used to cost the client nothing,
                    // so a renamed account could be password-guessed without
                    // ever hitting the lockout. Count it against the
                    // (IP, username) limit -- a real player needs it once.
                    recordLoginFailure(loginKey(this));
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
}

export default LoginHandler;
