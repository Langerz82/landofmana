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

// Account rules for DatabaseLogic: registering, logging in, saving a guest
// account, deleting an account, and an account's gems and notices. Mixed into
// DatabaseLogic.prototype by ../databaselogic.js.

import { Types } from '../../core/common.js';
import { worldHandlers, users } from '../../core/context.js';
import { redeemInvite } from '../../services/invites.js';
import { funnelNewAccount, funnelGuestSaved } from '../../services/funnel.js';
import { recordAccountFrom } from '../../user/limits.js';
import { DUMMY_BCRYPT_HASH } from '../../user/security.js';
import { GEMS_MAX } from '../limits.js';
import { lockUser } from './locks.js';
import { storedInt, clamp, nameTaken } from './values.js';

// Free gems a new account starts with. Guest accounts get them when they're
// saved as a real account instead (upgradeGuest below).
const NEW_ACCOUNT_GEMS = 2000;

// An account's stored notices text -> the list (anything unreadable counts
// as no notices).
const readNoticeList = (raw) => {
    try {
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
};

export default class AccountLogic {
    // FIX: this whole method was check-then-act -- ExistsUsername() (an
    // async smembers scan) had to come back false before anything below
    // ran, but nothing stopped two concurrent registrations for the same
    // username from both passing that check before either had written
    // anything. Whichever one's saveUserInfo() below landed second would
    // silently overwrite the first's hash/salt, letting the last request
    // "win" the account out from under the first registrant. SADD is
    // atomic in Redis -- it returns 0 if the member was already present --
    // so reserveUsername() (redis.js) uses it as the actual reservation
    // against the same "usr" set saveUserInfo() already adds to, rather
    // than only checking it first. Whichever request's SADD lands first
    // reserves the name; the loser sees added === false and bails before
    // writing anything else. (The ExistsUsername scan above is
    // case-insensitive and stays in front of this as a defense-in-depth
    // check for any differently-cased legacy data -- SADD itself is
    // case-sensitive, but usernames are expected to already be lowercased
    // by the caller, user/accounthandler.js's handleCreateUser.)
    createUser(user) {
        this.ExistsUsername(user.name, (name, res) => {
            if (res) {
                // FIX: was closing the connection on the very first "username taken" hit, so a
                // player who fat-fingered or picked an already-registered name got booted back to a
                // dead connection with one shot at registration. The attempt-counting/lockout logic
                // now lives on User (handleUsernameTaken() in user/accounthandler.js, next to the equivalent
                // passwordTries handling in checkUser()) rather than here, since it's User's own
                // state (usernameTries/connection) being managed, not anything DB-specific.
                user.handleUsernameTaken();
                return;
            }

            this.reserveUsername(user.name, (name, added, err) => {
                if (err) {
                    console.error(
                        'DatabaseLogic.createUser - usr SADD failed: ' +
                            JSON.stringify(err)
                    );
                    user.handleUsernameTaken();
                    return;
                }
                if (!added) {
                    // Lost the race: another request reserved this exact username
                    // between the ExistsUsername check above and this SADD.
                    user.handleUsernameTaken();
                    return;
                }

                const data = this.createUserValues(user);

                this.saveUserInfo(user.name, data, (username, data, err) => {
                    // The account record didn't save: undo the half-made
                    // account (so the name isn't left taken) and tell the client.
                    if (err) {
                        this.deleteUserRecord(user.name);
                        this.unreserveUsername(user.name);
                        user.endAuthAttempt();
                        user.connection.send([Types.UserMessages.UC_ERROR, 'servererror']);
                        return;
                    }
                    if (!user.isGuest) recordAccountFrom(user.remoteIp());
                    funnelNewAccount(user.name, user.isGuest); // drop-off counters (funnel.js)
                    user.hasLoggedIn = true;
                    users.set(user.name, user);

                    // Made by a CrazyGames login (user/crazygames.js): link it.
                    if (user.crazyGamesId) {
                        this.linkCrazyGames(user.crazyGamesId, user.name, (ok) => {
                            if (!ok) console.warn('createUser: could not link ' + user.name + ' to its CrazyGames user');
                        });
                    }

                    this.sendPlayers(user);

                    // Created with an invite code: reward the inviter. Guest
                    // accounts never send one here -- theirs comes with SAVE
                    // ACCOUNT (user/accounthandler.js handleUpgradeGuest).
                    if (!user.isGuest && user.inviteCode) {
                        redeemInvite(user.name, user.inviteCode, user.remoteIp());
                    }
                });
            });
        });
    }

    createUserValues(user) {
        // No looks yet: the gameserver gives every account the starter looks.
        user.looks = '';

        // Guest accounts (PLAY AS GUEST) start without the free gems: they get
        // them when the account is saved (upgradeGuest below), so clicking
        // PLAY AS GUEST over and over can't be used to farm gems.
        user.gems = user.isGuest ? 0 : NEW_ACCOUNT_GEMS;

        const curTime = new Date().getTime();
        const data = [
            user.hash,
            user.salt,
            0,
            '',
            curTime,
            0,
            [], // players
            user.gems,
            user.looks,
            [user.connection._connection.remoteAddress], // ipAddresses
            0,
            [], // bank

            // Optional e-mail from the create-account window ('' if none) --
            // saved as the u:<username> "email" field (redis.js saveUserInfo).
            user.email || '',
            // Guest account flag -- the u:<username> "guest" field.
            user.isGuest ? 1 : 0
        ];

        return data;
    }

    // SAVE ACCOUNT on a guest account (user/accounthandler.js handleUpgradeGuest): renames the
    // account from user.name to newName and gives it the new password hash and
    // e-mail, clears the guest flag, and adds the new-account gems the guest
    // account didn't get. Everything the account owns (its characters, bank,
    // gems, looks) lives in the u:<username> hash, so renaming that one key
    // moves it all.
    //
    // newName is reserved in the "usr" set first (atomic SADD, the same
    // reservation createUser() uses), so two players can't both take it.
    // done(code): null on success, otherwise an error code for the client.
    // A taken name is answered by user.handleUsernameTaken() itself (with the
    // attempts left), and done is not called.
    upgradeGuest(user, newName, hash, email, done) {
        const oldName = user.name;
        this.ExistsUsername(newName, (name, exists) => {
            if (exists) {
                user.handleUsernameTaken();
                return;
            }
            this.reserveUsername(newName, (name, added, err) => {
                if (err || !added) {
                    user.handleUsernameTaken();
                    return;
                }
                this.renameUserRecord(oldName, newName, (renamed, err2) => {
                    if (!renamed) {
                        console.error(
                            'DatabaseLogic.upgradeGuest - rename ' + oldName +
                                ' -> ' + newName + ' failed: ' + JSON.stringify(err2)
                        );
                        this.unreserveUsername(newName);
                        done('upgradefail');
                        return;
                    }
                    this.unreserveUsername(oldName);
                    this.relinkCrazyGames(newName);
                    this.setUserFields(
                        newName,
                        {
                            username: newName,
                            hash: hash,
                            salt: '',
                            email: email || '',
                            guest: 0
                        },
                        (ok, err3) => {
                            if (!ok) {
                                console.error(
                                    'DatabaseLogic.upgradeGuest - saving ' + newName +
                                        ' failed: ' + JSON.stringify(err3)
                                );
                                done('upgradefail');
                                return;
                            }
                            this.modifyGems(newName, NEW_ACCOUNT_GEMS);
                            user.gems = Math.min(user.gems + NEW_ACCOUNT_GEMS, GEMS_MAX);
                            funnelGuestSaved(oldName, newName); // drop-off counters (funnel.js)
                            done(null);
                        }
                    );
                });
            });
        });
    }

    // Forgot-password window (user/accounthandler.js handleForgotPassword): callback(email) with the
    // account's stored e-mail ('' if it has none), or callback(null) if there is no
    // such account.
    getUserEmail(username, callback) {
        this.ExistsUsername(username, (name, res) => {
            if (!res) {
                callback(null);
                return;
            }
            // FIX: was loadUserInfo(), which also clears the staged
            // "gemsoffline" credit (it's meant for logins, which fold it into
            // "gems") -- so a forgot-password request silently threw away any
            // gems waiting for the account (admin credits, invite rewards).
            this.loadUserEmailAndNotices(username, (email) => {
                callback(email ? String(email) : '');
            });
        });
    }

    // Settings window (user/accounthandler.js handleUpdateEmail): callback(ok).
    saveUserEmail(username, email, callback) {
        this.setUserEmail(username, email, (name, ok) => callback(ok));
    }

    removeUser(user) {
        this.loadUserInfo(user.name, (username, data) => {
            if (data === null) {
                user.connection.send([Types.UserMessages.UC_ERROR, 'servererror']);
                user.connection.close();
                return;
            }
            const db_user = {
                hash: data.hash,
                salt: data.salt
            };

            // (The password hash and salt are no longer logged.)
            console.info('removeUser: checking the password for ' + user.name);
            // FIX: checkUser() can no longer synchronously return true/false now
            // that it may need to bcrypt.compare() (inherently async) -- see the
            // FIX comment on checkUser() in user/loginhandler.js. Pass a callback instead.
            user.checkUser(db_user, true, (matched) => {
                if (matched) {
                    console.error('USER CHECK USER SUCCESS');
                    // FIX: threw for an account with no characters
                    // (`players` unset).
                    const playerNames = (data.players || []).filter(Boolean);
                    for (let i = 0; i < playerNames.length; ++i) {
                        this.deletePlayerRecord(playerNames[i]);
                    }
                    this.unlinkCrazyGames(user.name);
                    // SECURITY: remembered devices' tokens used to outlive
                    // the account (they only expire after 60 days), so a
                    // deleted -- or deleted and re-registered -- name still
                    // passed handleLoginToken().
                    this.revokeLoginTokens(user.name);
                    this.deleteUserRecord(user.name);
                    this.unreserveUsername(user.name);
                    // Free the deleted characters' guild places (and any
                    // leadership) straight away on every online world.
                    if (playerNames.length > 0) {
                        for (const wh of worldHandlers) {
                            if (wh.world && wh.game_server)
                                wh.send([Types.UserMessages.UW_PLAYERS_DELETED, playerNames]);
                        }
                    }
                    user.connection.send([
                        Types.UserMessages.UC_ERROR,
                        'removed_user_ok'
                    ]);
                    user.connection.close();
                    return;
                }
                user.connection.send([
                    Types.UserMessages.UC_ERROR,
                    'removed_user_fail'
                ]);
                user.connection.close();
            });
        });
    }

    // TODO load created Player summaries too.
    loadUser(user) {
        this.ExistsUsername(user.name, (name, res) => {
            if (!res) {
                // SECURITY: an unknown username used to be answered with a
                // bare 'invalidlogin' straight away, while a wrong password
                // for a real account got 'invalidlogin' + the tries left, and
                // only after a bcrypt check -- so the reply (and its timing)
                // told anyone which usernames exist. Run the same check
                // against a hash nobody can match: same reply, same timing,
                // same lockout counting. No token login can pass it.
                user.tokenVerifiedFor = null;
                user.checkUser(
                    { hash: DUMMY_BCRYPT_HASH, salt: '', ipAddresses: [] },
                    false,
                    () => {}
                );
                return;
            }

            this.loadUserInfo(user.name, (username, data) => {
                // Database error (or the record vanished): answer the client
                // instead of leaving the login waiting.
                if (data === null) {
                    user.endAuthAttempt();
                    user.connection.send([Types.UserMessages.UC_ERROR, 'servererror']);
                    return;
                }
                /*const db_user = {
          "hash": data.hash,
          "salt": data.salt,
          "banTime": data.banTime,
          "banDuration": data.banDuration,
          "lastLoginTime": data.lastLoginTime,
          "membership": data.membership,
          "players": data.players,
          "ipAddresses": data.ipAddresses,
          "gems": data.gems,
          // FIX: was `"looks": data.looks2`. User.prototype.loadUser() in
          // user/user.js reads this field as `db_user.looks2` (to decode the
          // saved base64 appearance data) -- naming it "looks" here meant
          // that check was always undefined/falsy, so the decode branch
          // never ran and every login silently reset the player's saved
          // look to the all-zero/beginner default instead of loading what
          // they actually had saved.
          "looks2": data.looks2
        };*/

                this.loadUserData(user, data);

                // FIX: checkUser() can no longer synchronously return true/false now
                // that it may need to bcrypt.compare() (inherently async) -- see the
                // FIX comment on checkUser() in user/loginhandler.js. Pass a callback instead
                // (this function's own return value was already discarded by the
                // enclosing loadUserInfo callback either way).
                user.checkUser(data, false, (matched) => {
                    if (!matched) {
                        return;
                    }
                    const ipAddress = user.connection._connection.remoteAddress;
                    // Was reading "ipAddesses" (typo) which never matched the stored
                    // "ipAddresses" field, so this always fell into the first branch and
                    // overwrote the IP history with just the current IP on every login.
                    // Also `toString(...)` was called as a bare function rather than
                    // String(data.ipAddresses)/data.ipAddresses.toString().
                    // data.ipAddresses is an array (redis.js loadUserInfo()).
                    const known = data.ipAddresses || [];
                    if (!known.includes(ipAddress)) {
                        this.setUserIpAddresses(user.name, known.concat(ipAddress));
                    }
                    this.setUserLastLoginTime(
                        user.name,
                        new Date().getTime()
                    );

                    this.sendPlayers(user);
                });
            });
        });
    }

    loadUserData(user, data) {
        // Shown in the settings window (User.sendPlayers sends it as UC_USER_INFO).
        user.email = data.email ? String(data.email) : '';
        // One-time notices (e.g. a rename by the name cleanup, see
        // database/redis/migrations/names.js sanitizeNames), shown after this login
        // and then cleared -- user/loginhandler.js sendNotices().
        user.notices = [];
        try {
            const notices = data.notices ? JSON.parse(data.notices) : [];
            if (Array.isArray(notices)) user.notices = notices.map(String);
        } catch (e) {
            user.notices = [];
        }
        // Guest account (PLAY AS GUEST) -- the clients show SAVE ACCOUNT for it.
        user.isGuest = String(data.guest) === '1';
        if (!data.gems) {
            data.gems = 2000;
        } else {
            data.gems = parseInt(data.gems);
        }

        // FIX: fold in any gems staged by an admin's addUserGemsOffline()
        // call (redis.js) -- mirrors this class's own loadPlayerInfo()
        // offlineGold handling below for gold_0, and closes the same gap:
        // previously nothing ever read "gemsoffline" back out, so gems
        // credited while a player wasn't online just sat in that field
        // forever and never reached the account. redis.js's loadUserInfo()
        // now atomically reads and clears "gemsoffline" as part of its own
        // HGETALL/HDEL multi (see that function's FIX comment), so this
        // can't double-count or drop a concurrent addUserGemsOffline()
        // credit landing mid-read. The credit is persisted immediately via
        // modifyGems()'s atomic HINCRBY, fired without waiting on its
        // callback -- same fire-and-forget pattern loadPlayerInfo() uses for
        // offlineGold -- so it's durable in Redis right away rather than
        // only living in this in-memory `data.gems` until something else
        // happens to write "gems" back out.
        const offlineGems = parseInt(data.gemsoffline, 10) || 0;
        if (offlineGems !== 0) {
            data.gems += offlineGems;
            this.modifyGems(user.name, offlineGems);
        }

        // FIX: clamp the in-memory gems value into [0, GEMS_MAX] here.
        // modifyGems() (just called above) already keeps the persisted
        // "gems" field in range (its increment and clamp are one atomic
        // step in redis.js), but that write lands asynchronously, after
        // this method returns -- without also
        // clamping `data.gems`, this method could still hand back (and this
        // session could act on immediately, or later re-persist via
        // saveUserInfo()/savePlayerUserInfo() in redis.js, which write
        // whatever "gems" value they're given with no clamp of their own)
        // an out-of-range value for the window before that correction
        // lands, or whenever `data.gems` starts out-of-range for a reason
        // other than this `offlineGems` fold (e.g. a value written directly
        // to Redis some other way).
        data.gems = Math.max(0, Math.min(data.gems, GEMS_MAX));

        // REFACTOR: reads "looks_b64" now, not "looks2" -- redis.js's
        // loadUserInfo() (this method's caller, via loadUser() above) HGETALLs
        // u:<username>, whose appearance field database/redis/migrations/'s
        // migrateLooksToBase64() has already converted to "looks_b64" (the new
        // bit-packed-then-base64 Utils.BinArrayToBase64()/Base64ToBinArray()
        // format, shared/js/utils.js) for every account by the time this can
        // run -- app/bootstrap.js awaits DBLogic.migrationReady before accepting
        // connections.
        // Passed to the gameserver as stored (a base64 bit string); the
        // gameserver adds the starter looks.
        data.looks = data.looks_b64 || '';

        // FIX: this logged the whole account record on every login --
        // e-mail, IP addresses, bank, appearance. Only the name now.
        console.info('loadUserData: ' + user.name);

        // FIX: was `user.looks = ...` / `user.gems = ...` -- `user` isn't
        // defined anywhere in this method's scope (no such parameter or local),
        // so this threw ReferenceError: user is not defined on every login.
        // Should be `this`, same as the equivalent assignments in
        // createDefaultValues() above.
        user.looks = data.looks;
        user.gems = data.gems;

        return data;
    }

    // FIX: the "looks_b64 missing -> default-fill from user.looks" decision
    // used to live inline in redis.js's loadPlayerUserInfo(), which took the
    // whole `user` object just to read user.name/user.looks. That
    // default-fill is a business-logic decision, not a data-retrieval
    // concern -- redis.js's loadPlayerUserInfo() now just takes a plain
    // username and hands back the raw [gems, looks_b64] pair; this applies
    // the same fallback on top of it. The fallback encode below already uses
    // the new Utils.BinArrayToBase64() codec, so a first-ever save for an
    // account with no stored appearance yet goes straight to "looks_b64"
    // (via savePlayerUserInfo(), redis.js) without ever touching "looks2".
    loadPlayerUserInfo(user, callback) {
        this.readPlayerUserInfo(user.name, (username, data) => {
            if (data === null) {
                if (callback) callback(username, null);
                return;
            }
            if (data[1] === null) data[1] = user.looks || '';
            // ADMIN: normalize the raw Redis "admin" field (null / "0" /
            // "1") to a plain 0/1 so the gameserver never has to guess.
            data[2] = data[2] === '1' || data[2] === 1 ? 1 : 0;

            if (callback) {
                callback(username, data);
            }
        });
    }

    // Under the account's lock: it writes gems (see modifyGems()).
    savePlayerUserInfo(username, playerName, data, callback) {
        lockUser(username, (release) => {
            this.writePlayerUserInfo(username, playerName, data, (...args) => {
                release();
                if (callback) callback(...args);
            });
        });
    }

    // A new account's whole record, under the account's lock (it writes
    // gems). callback(username, data, err).
    saveUserInfo(username, data, callback) {
        lockUser(username, (release) => {
            this.writeUserInfo(username, data, (...args) => {
                release();
                if (callback) callback(...args);
            });
        });
    }

    // Whether an account / character name is taken, whatever its case:
    // callback(name, taken).
    ExistsUsername(name, callback) {
        nameTaken(
            (n, cb) => this.hasUsername(n, cb),
            (cb) => this.listUsernames(cb),
            name,
            callback
        );
    }

    // ADMIN: sets (flag truthy) or clears (flag falsy) the account's admin
    // flag. Only for an account that already exists, so a typo'd username
    // can't create a stray account record holding nothing but the flag.
    // callback(username, ok, err).
    setUserAdmin(username, flag, callback) {
        this.userExists(username, (err, exists) => {
            if (err || !exists) {
                if (callback) callback(username, false, err);
                return;
            }
            this.setUserAdminFlag(username, flag, (err2) => {
                if (callback) callback(username, !err2, err2);
            });
        });
    }

    // Adds diff to the account's gems, kept within [0, GEMS_MAX] -- read, add
    // and write back under the account's lock.
    modifyGems(username, diff) {
        diff = parseInt(diff, 10) || 0;

        lockUser(username, (release) => {
            const fail = (err) => {
                release();
                console.warn('modifyGems: save error ' + err);
            };
            this.readUserGems(username, (err, stored) => {
                if (err) return fail(err);
                const current = storedInt(stored);
                if (current === null) return fail('gems is not a whole number');
                this.writeUserGems(username, clamp(current + diff, GEMS_MAX), (err2) => {
                    if (err2) return fail(err2);
                    release();
                });
            });
        });
    }

    // Under the account's lock: it can clear "notices" (see addUserNotice()).
    clearUserFields(username, fields, callback) {
        lockUser(username, (release) => {
            this.deleteUserFields(username, fields, (...args) => {
                release();
                if (callback) callback(...args);
            });
        });
    }

    // callback(email, notices): the account's e-mail ('' if none) and its
    // pending notices (array of strings).
    loadUserEmailAndNotices(username, callback) {
        this.readUserEmailAndNotices(username, (err, reply) => {
            if (err || !Array.isArray(reply)) {
                callback('', []);
                return;
            }
            callback(reply[0] ? String(reply[0]) : '', readNoticeList(reply[1]).map(String));
        });
    }

    // Appends one line to the account's notices (shown once at the next
    // login -- user/loginhandler.js sendNotices), under the account's lock so
    // a notice added at the same moment by something else isn't lost.
    addUserNotice(username, text) {
        lockUser(username, (release) => {
            this.readNotices(username, (err, raw) => {
                if (err) {
                    release();
                    console.warn('addUserNotice: ' + err);
                    return;
                }
                const notices = readNoticeList(raw);
                notices.push(text);
                this.writeNotices(username, notices, (err2) => {
                    release();
                    if (err2) console.warn('addUserNotice: ' + err2);
                });
            });
        });
    }
}
