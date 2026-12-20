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

// REFACTOR: split out of redis.js's DatabaseHandler class. This is the
// whole account/player data layer the rest of the userserver uses (as
// context.js's DBLogic): registration and login orchestration, player
// creation, the game rules on stored data (caps, bans, invites, locks), and
// -- in the STORAGE section at the bottom -- which collections and fields
// hold what and how values are encoded. The database itself is reached only
// through the generic calls of redis/redis.js (records, values, sets,
// sorted sets, batches), which knows nothing about the game; another
// database would replace that file and leave this one alone.
//
// NOTE: this class used to also own offline-gold-transfer sequencing as a
// separate method (transferOfflineGold(), calling redis.js's
// getGoldOffline()/resetGoldOffline(), later takeGoldOffline()/
// addGoldOffline()) with its own call site in worldhandler.js, fired once a
// player's save had completed. That separate method and call site are gone
// -- folding staged "goldoffline" into gold_0 is now just one more step
// inside this class's own loadPlayerInfo() below, run at load time instead
// of save time (see that function's FIX comment, and the REFACTOR comment
// further down this file where transferOfflineGold() used to live).
//
// Instantiated once in main.js, right after the database handler, taking it
// via constructor injection -- it never touches a raw Redis client.

import { Types, Utils, AppearanceData } from '../common.js';
import { worldHandlers, users } from '../context.js';
import { redeemInvite } from '../invites.js';
import { recordAccountFrom } from '../user/limits.js';
import { DUMMY_BCRYPT_HASH } from '../user/security.js';
import {
    SPRITE_FIELDS,
    PLAYER_FIELD_CODECS,
    shortcutsCodec,
    completeQuestsCodec,
    dailyCodec,
    nameListCodec,
    ipListCodec,
    itemsCodec,
    appearancesCodec,
    userLooksFromStored,
    userRecordFromStored,
    appearancesField,
    legacyLooksField,
    auctionCodec,
    pricesCodec,
    expsCodec,
    pStatsCodec
} from './storageformat.js';
import { PLAYER_GOLD_MAX, GEMS_MAX } from './limits.js';
import { withLock } from './keylock.js';
import { funnelNewAccount, funnelGuestSaved } from '../funnel.js';

// Free gems a new account starts with. Guest accounts get them when they're
// saved as a real account instead (upgradeGuest below).
const NEW_ACCOUNT_GEMS = 2000;

// World data -- auctions, guilds, appearance prices, bans -- is held by the
// gameserver and saved back whole. If loading it failed and the gameserver
// carried on with nothing, its next save wrote "nothing" over the real data;
// so a load that hits a database error is retried after this long (and
// logged) until it succeeds.
const WORLD_LOAD_RETRY_MS = 5000;
const retryWorldLoad = (what, err, retry) => {
    console.error(
        what + ' failed (' + err + ') -- retrying in ' + WORLD_LOAD_RETRY_MS / 1000 + 's.'
    );
    setTimeout(retry, WORLD_LOAD_RETRY_MS).unref();
};

// "Is this name taken": an exact match first (one cheap set lookup -- the
// usual case), then, only if that misses, every name compared
// case-insensitively, so "Bob" can't be registered next to "bob" (or a
// differently-cased old record). has(name, cb(err, found)) and
// list(cb(err, names)) are the DatabaseHandler set reads.
// A stored whole number (null/missing counts as 0), or null if it isn't one
// -- the values Redis's HINCRBY would refuse to add to.
const storedInt = (v) => {
    if (v === null || v === undefined) return 0;
    return /^-?\d+$/.test(String(v)) ? parseInt(v, 10) : null;
};
const clamp = (v, max) => Math.max(0, Math.min(v, max));

// One stored character field, decoded / encoded (storageformat.js).
const readPlayerField = (field, raw) => PLAYER_FIELD_CODECS[field].read(raw);
const writePlayerField = (field, value) => PLAYER_FIELD_CODECS[field].write(value);

// Per-key locks (keylock.js) for the read-then-write steps below. Every
// write to a locked value goes through its lock: an account's gems and
// notices ("user:"), a character's gold ("player:"), an account's invite
// rate limit ("invites:"). Each wrapper releases the lock before calling
// its caller back, so a callback can take the same lock again.
const lockUser = (username, fn) => withLock('user:' + username, fn);
const lockPlayer = (playerName, fn) => withLock('player:' + playerName, fn);
const lockInvites = (username, fn) => withLock('invites:' + username, fn);
const lockTokens = (username, fn) => withLock('tokens:' + username, fn);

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

function nameTaken(has, list, name, callback) {
    const nameLower = name.toLowerCase();
    has(name, (err, exact) => {
        if (!err && exact) {
            if (callback) callback(name, true);
            return;
        }
        list((err2, names) => {
            const lower = (names || []).map((n) => n.toLowerCase());
            if (callback) callback(name, lower.includes(nameLower));
        });
    });
}

class DatabaseLogic {
    constructor(db) {
        // The database handler (redis/redis.js): generic calls only -- see
        // the STORAGE section at the bottom of this class.
        this.db = db;
    }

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
        const lenLooks = AppearanceData.Data.length;
        user.looks = new Uint8Array(lenLooks);
        for (let i = 0; i < lenLooks; ++i) {
            user.looks[i] = 0;
        }

        user.looks[0] = 1;
        user.looks[50] = 1;
        user.looks[77] = 1;
        user.looks[151] = 1;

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
            Utils.BinArrayToBase64(user.looks),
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
        // run -- main.js awaits DBLogic.migrationReady before accepting
        // connections.
        const len = AppearanceData.Data.length;
        data.looks = new Uint8Array(len);
        if (data.looks_b64) {
            data.looks = Utils.Base64ToBinArray(data.looks_b64, len);
        }

        // [77,0,151,50] - Beginner Looks values.
        data.looks[0] = 1;
        data.looks[50] = 1;
        data.looks[77] = 1;
        data.looks[151] = 1;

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

    // True if playerName is in this account's saved player list.
    userOwnsPlayer(username, playerName, callback) {
        this.getUserPlayerNames(username, (username, reply) => {
            callback(Array.isArray(reply) && reply.includes(playerName));
        });
    }

    // Adds a character to the account's list (if it isn't there yet) -- a
    // read-then-write, so under the account's lock. callback() once done.
    createPlayerNameInUser(username, playerName, callback) {
        lockUser(username, (release) => {
            const done = () => {
                release();
                if (callback) callback();
            };
            this.getUserPlayerNames(username, (username, reply) => {
                // Couldn't read the list: don't save one holding only the new
                // character over the account's real list.
                if (reply === null) {
                    console.error(
                        'DatabaseLogic.createPlayerNameInUser: could not read ' + username +
                            "'s characters -- " + playerName + ' not added to the list.'
                    );
                    return done();
                }
                if (reply.includes(playerName)) return done();
                this.setUserPlayerNames(username, reply.concat(playerName), () => done());
            });
        });
    }

    sendPlayers(user) {
        this.getUserPlayerNames(user.name, (username, reply) => {
            // Couldn't read the character list. The account is already
            // logged in on this connection (in `users`), so a retry on it
            // would get "already logged in": close it instead -- that also
            // logs the account out (main.js conn.onClose) -- and the player
            // can simply log in again.
            if (reply === null) {
                user.connection.send([Types.UserMessages.UC_ERROR, 'servererror']);
                user.connection.close();
                return;
            }
            console.info('players_reply:' + JSON.stringify(reply));
            if (reply.length === 0) {
                user.sendPlayers();
                return;
            }
            const playerNames = reply;
            // One slot per listed name, in list order. FIX: a listed
            // character whose record couldn't be read (or no longer exists)
            // was skipped without counting towards the total, so if it was
            // the last reply the list was never sent and the login hung; the
            // list also came out in reply order rather than account order.
            const slots = new Array(playerNames.length).fill(null);
            let count = 0;
            const done = () => {
                if (++count === playerNames.length) {
                    user.sendPlayers(slots.filter(Boolean));
                }
            };
            playerNames.forEach((listedName, i) => {
                this.getPlayerSummaryFields(listedName, (playerName, err, reply) => {
                    if (err || !reply || !reply[0]) {
                        console.info(
                            'DatabaseLogic.sendPlayers: no record for ' + listedName +
                                (err ? ' (' + err + ')' : '')
                        );
                        done();
                        return;
                    }

                    const [name, map, exps, colors, sprites] = reply;
                    const text = (v) => (v === null || v === undefined ? '' : String(v));
                    slots[i] = {
                        name: name,
                        map: text(map && map.mapIndex),
                        exp: text(exps && exps.base),
                        colors: (colors || []).map(text),
                        sprites: SPRITE_FIELDS.filter((k) => sprites && k in sprites).map((k) => text(sprites[k]))
                    };
                    done();
                });
            });
        });
    }

    // FIX: this only ever checked ExistsPlayerName() and reported true/false --
    // the actual reservation (sadd("player", data[0])) didn't happen until
    // savePlayerInfo() (redis.js), which fires only after a full round trip
    // through worldhandler.js's createPlayerToWorld() -> gameserver load ->
    // WU_SAVE_PLAYER_DATA handshake (multiple seconds, not a single async
    // tick). Two different users could both pass the ExistsPlayerName check
    // here for the same name within that window, and whichever's
    // savePlayerInfo() landed second would silently overwrite the other's
    // "p:<name>" character data. Take out a short-lived, self-expiring
    // reservation lock right here instead via reservePlayerNameLock()
    // (redis.js's atomic SET NX EX) -- with a TTL so an abandoned/failed
    // creation doesn't permanently squat the name forever. savePlayerInfo()'s
    // own sadd("player", data[0]) is still the real, permanent reservation
    // once creation actually succeeds; this just closes the gap before that.
    createPlayer(playerName, callback) {
        this.ExistsPlayerName(playerName, (name, res) => {
            if (res) {
                if (callback) {
                    callback(playerName, false);
                }
                return;
            }

            this.reservePlayerNameLock(
                playerName,
                60,
                (name, acquired, err) => {
                    if (err) {
                        console.error(
                            'DatabaseLogic.createPlayer - reservation lock failed: ' +
                                JSON.stringify(err)
                        );
                        if (callback) {
                            callback(playerName, false);
                        }
                        return;
                    }
                    if (!acquired) {
                        // Someone else is already in the middle of creating this exact
                        // player name right now.
                        if (callback) {
                            callback(playerName, false);
                        }
                        return;
                    }

                    console.info('CREATING PLAYER');
                    if (callback) {
                        callback(playerName, true);
                    }
                }
            );
        });
    }

    // REFACTOR: this used to call redis.js's getGoldOffline()/resetGoldOffline(),
    // then takeGoldOffline(), then addGoldOffline() -- each version reading
    // and clearing the staged "goldoffline" field and crediting gold_0 at the
    // point a player's save completed (logout or autosave). Removed entirely:
    // offline gold credits (addPlayerGoldOffline(), redis.js, called from
    // userserver's worldhandler.js handleAddPlayerGold()) are now folded into
    // gold_0 at *load* time instead, inside this class's own loadPlayerInfo()
    // below (redis.js's loadPlayerInfo() only reads "goldoffline" and
    // atomically clears it -- see that function's FIX comment for why
    // crediting at load time, rather than at save time, is what actually
    // removes the "live session's next autosave clobbers the credit" race,
    // instead of just working around it with a staged field that needed a
    // second call site to reconcile). There is nothing left for this method
    // to do, so it -- and its only call site (worldhandler.js's
    // checkPlayerSaved) -- have been removed.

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
            if (data[1] === null) {
                const b64 = Utils.BinArrayToBase64(user.looks);
                data[1] = b64;
            }
            // ADMIN: normalize the raw Redis "admin" field (null / "0" /
            // "1") to a plain 0/1 so the gameserver never has to guess.
            data[2] = data[2] === '1' || data[2] === 1 ? 1 : 0;

            if (callback) {
                callback(username, data);
            }
        });
    }

    // FIX: this used to run a repair pass (sanitizeGoldField()) here,
    // clamping a negative gold_0/gold_1 back to 0 and persisting the repair
    // via setPlayerGold(). Removed -- there's no remaining path that can ever
    // put a negative value into gold_0/gold_1 in the first place:
    //   - The only full-write path, savePlayerInfo() below, is gated by
    //     userserver/js/format.js's WU_SAVE_PLAYER_DATA check (msg[4] is
    //     validated as a [number>=0, number>=0] tuple) *before*
    //     worldhandler.js ever calls this class's savePlayerInfo() -- a save
    //     with a negative gold value fails that check and the whole
    //     connection gets closed, so the negative value never reaches Redis
    //     at all.
    //   - The other direct mutation path, modifyGold()'s clamped HINCRBY, is
    //     now called from this class's own loadPlayerInfo() below (persisting
    //     whatever was staged in "goldoffline" -- addPlayerGoldOffline() --
    //     straight to gold_0 once it's read back out at load time). The
    //     amount passed there can be negative ("goldoffline" is an
    //     unclamped signed staging delta -- see that function's NOTE
    //     comment), but that no longer matters: modifyGold() now clamps
    //     gold_0/gold_1 into [0, PLAYER_GOLD_MAX] itself after every HINCRBY
    //     (see its own FIX comment), so the persisted field can't go
    //     negative (or over the cap) regardless of what delta fed it.
    // (The gameserver-side race this used to guard against -- two
    // near-simultaneous shop purchases both passing playeritems.js's
    // in-memory affordability check before either lands -- can still produce
    // a negative value in the gameserver's own in-memory gold, but that
    // negative value just fails the format check above and the whole save is
    // rejected; it never makes it into Redis as a silently-corrupted value.)
    //
    // The player record (redis.js loadPlayerInfo()) is a JSON object; this
    // turns gold/bankGold from Redis's stored strings into numbers, and folds
    // in any "goldOffline" credit staged by addPlayerGoldOffline(). That
    // credit is persisted straight away with modifyGold()'s atomic HINCRBY,
    // and goldOffline is dropped from the record before it goes to the
    // gameserver.
    loadPlayerInfo(username, playerName, callback) {
        // JSON: `raw` is the player object (redis.js loadPlayerInfo()); the
        // gold fields come back as stored strings and "goldOffline" is
        // folded into gold and dropped before this goes to the gameserver.
        this.readPlayerInfo(username, playerName, (playername, raw) => {
            if (raw === null) {
                if (callback) callback(playername, null);
                return;
            }
            const data = Object.assign({}, raw);
            delete data.goldOffline;
            data.gold = parseInt(raw.gold, 10) || 0;
            data.bankGold = parseInt(raw.bankGold, 10) || 0;

            const offlineGold = parseInt(raw.goldOffline, 10) || 0;
            if (offlineGold !== 0) {
                data.gold += offlineGold;
                this.modifyGold(playername, offlineGold, 0, () => {});
            }

            // FIX: clamp the in-memory gold_0 value into [0, PLAYER_GOLD_MAX]
            // here, mirroring loadUserData()'s equivalent data.gems clamp
            // above. modifyGold() (just called above) already keeps the
            // persisted gold_0 field in range (its increment and clamp are
            // one atomic step in redis.js), but that write lands
            // asynchronously, after this method returns --
            // without also clamping `data[4]`, this method could still hand
            // back an out-of-range value for the window before that
            // correction lands, and that value is what worldhandler.js
            // forwards straight onto the WU_SAVE_PLAYER_DATA wire as this
            // session's starting gold_0 (see the REFACTOR comment above).
            data.gold = Math.max(0, Math.min(data.gold, PLAYER_GOLD_MAX));

            if (callback) {
                callback(playername, data);
            }
        });
    }

    // `data` is the player object from WU_SAVE_PLAYER_DATA (format.js has
    // checked its shape), passed straight through to redis.js -- under the
    // player's lock, since it writes gold_0 (see modifyGold()).
    savePlayerInfo(playerName, data, callback) {
        lockPlayer(playerName, (release) => {
            this.writePlayerInfo(playerName, data, (...args) => {
                release();
                if (callback) callback(...args);
            });
        });
    }

    // Every database call elsewhere in the userserver goes through this class
    // (context.js exports only DBLogic, not the database handler).
    // Remember-me tokens (user/loginhandler.js handleLoginToken / handleMakeLoginToken):
    // logs out every device that remembered this account. Called when the
    // password is changed or reset, not when it's only re-hashed.
    revokeLoginTokens(username) {
        // Under the account's token lock, so a token being made at the same
        // moment (saveLoginToken()) can't slip between the read and the
        // delete and survive.
        lockTokens(username, (release) => {
            this.listLoginTokens(username, (err, hashes) => {
                this.deleteLoginTokens(username, err ? [] : hashes || [], () => release());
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

    ExistsPlayerName(name, callback) {
        nameTaken(
            (n, cb) => this.hasPlayerName(n, cb),
            (cb) => this.listPlayerNames(cb),
            name,
            callback
        );
    }

    // Adds golddiff (a number or numeric string) to the player's gold of
    // `type` (0 = carried, default; 1 = bank), kept within [0,
    // PLAYER_GOLD_MAX] -- read, add and write back under the player's lock,
    // so two changes at once can't lose one. callback(playerName, golddiff,
    // type) either way.
    modifyGold(playerName, golddiff, type, callback) {
        console.info('modifyGold: playerName:' + playerName);
        console.info('golddiff:' + golddiff);
        console.info('type:' + type);

        type = type || 0;
        golddiff = parseInt(golddiff);
        const done = () => {
            if (callback) callback(playerName, golddiff, type);
        };

        lockPlayer(playerName, (release) => {
            const fail = (err) => {
                release();
                console.warn('modifyGold: save gold error ' + err);
                done();
            };
            if (!Number.isInteger(golddiff)) return fail('not a whole number: ' + golddiff);
            this.readPlayerGold(playerName, type, (err, stored) => {
                if (err) return fail(err);
                const current = storedInt(stored);
                if (current === null) return fail('gold_' + type + ' is not a whole number');
                const total = current + golddiff;
                this.writePlayerGold(playerName, type, clamp(total, PLAYER_GOLD_MAX), (err2) => {
                    if (err2) return fail(err2);
                    release();
                    console.info('modifyGold.gold: ' + total);
                    done();
                });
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

    // [{ username, banTime }, ...] from a gameserver (format-checked). A
    // banTime in the future is a ban (a re-ban overwrites the end time); one
    // that isn't lifts that user's ban (the gameserver's "unbanuser" sends
    // banTime = now). callback(number of new bans, err).
    saveBans(data, callback) {
        console.info('saveBans');
        const now = Date.now();
        const active = [];
        const lifted = [];
        for (const rec of Array.isArray(data) ? data : []) {
            if (!rec || typeof rec !== 'object') continue;
            if (typeof rec.username !== 'string' || rec.username === '') continue;
            const banTime = parseInt(rec.banTime, 10);
            if (banTime > now) active.push([rec.username, banTime]);
            else lifted.push(rec.username);
        }
        if (active.length === 0 && lifted.length === 0) {
            if (callback) callback(0);
            return;
        }
        // FIX: the callback always runs -- without it the world's "bans
        // saved" flag never got set and a shutdown waited out its timeout.
        this.writeBans(active, lifted, (err, count) => {
            if (callback) callback(count, err || null);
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

    // Saves to the shared bank if the account has one, else to this
    // character's own bank (see loadUserBank()) -- under the account's lock,
    // since it reads before it writes. callback(username, err) always runs.
    saveUserBank(username, playerName, data, callback) {
        console.info('saveUserBank: ' + data);
        lockUser(username, (release) => {
            const done = (err) => {
                release();
                if (callback) callback(username, err || null);
            };
            this.readAccountBank(username, (err, shared) => {
                // A read error writes nothing: the wrong bank must never be
                // written for an account on the shared bank.
                if (err) {
                    console.error('saveUserBank ' + username + ': ' + err);
                    return done(err);
                }
                const write = shared !== null
                    ? (cb) => this.writeAccountBank(username, data, cb)
                    : (cb) => this.writeCharacterBank(playerName, data, cb);
                write((err2) => {
                    if (err2) console.error('saveUserBank ' + username + ': ' + err2);
                    done(err2);
                });
            });
        });
    }

    // BANK -- account-level (the shared bank, one for every character on the
    // account) for accounts migrateBankToUser() (redis/migrations/bank.js)
    // was able to merge. An account whose characters' combined bank items
    // didn't fit in one shared bank was left unmerged: each character keeps
    // its own bank, so `playerName` is needed too. callback(username, items)
    // -- [] for a brand-new account -- or callback(username, null) on a
    // database error (the login is then abandoned rather than falling back to
    // a character bank that may be stale or empty).
    loadUserBank(username, playerName, callback) {
        this.readAccountBank(username, (err, shared) => {
            if (err) {
                console.error('loadUserBank ' + username + ': ' + err);
                if (callback) callback(username, null);
                return;
            }
            if (shared !== null) {
                if (callback) callback(username, shared);
                return;
            }
            this.readCharacterBank(playerName, (err2, own) => {
                if (err2) {
                    console.error('loadUserBank (character bank) ' + playerName + ': ' + err2);
                    if (callback) callback(username, null);
                    return;
                }
                if (callback) callback(username, own);
            });
        });
    }

    loadAuctions(worldKey, callback) {
        this.readAuctions(worldKey, (err, auctions) => {
            if (err) {
                retryWorldLoad('loadAuctions ' + worldKey, err, () => this.loadAuctions(worldKey, callback));
                return;
            }
            if (callback) callback(worldKey, auctions);
        });
    }

    // No callback when no prices are saved yet: the gameserver keeps its
    // default prices.
    loadLooks(worldKey, callback) {
        this.readLooks(worldKey, (err, prices) => {
            if (err) {
                retryWorldLoad('loadLooks ' + worldKey, err, () => this.loadLooks(worldKey, callback));
                return;
            }
            if (prices && callback) callback(worldKey, prices);
        });
    }

    loadGuilds(worldKey, callback) {
        this.readGuilds(worldKey, (err, json) => {
            if (err) {
                retryWorldLoad('loadGuilds ' + worldKey, err, () => this.loadGuilds(worldKey, callback));
                return;
            }
            if (callback) callback(worldKey, json);
        });
    }

    // Every ban still in force: callback([{ username, banTime }, ...]) -- the
    // format the gameserver's BanManager expects. Expired bans are removed
    // from the database here.
    loadBans(callback) {
        this.readBans((err, bans) => {
            if (err) {
                retryWorldLoad('loadBans', err, () => this.loadBans(callback));
                return;
            }
            const now = Date.now();
            const data = [];
            const expired = [];
            for (const username in bans || {}) {
                const banTime = parseInt(bans[username], 10);
                if (!(banTime > now)) {
                    expired.push(username);
                    continue;
                }
                data.push({ username, banTime });
            }
            if (expired.length > 0) this.deleteBans(expired);
            if (callback) callback(data);
        });
    }

    // LEADERBOARD
    // Every player's ranking stats, for leaderboard.js: callback(rows) with
    // rows = [[name, exp, pk, pd, [achievement totals by index]], ...]. exp is
    // the base exp (exps[0]); pk/pd are pStats[0]/pStats[1] (PvP kills/deaths),
    // each a whole number >= 0; the totals are the running achievement totals
    // (shared/js/leaderboardrank.js ranks each one). On an error, callback(null).
    loadLeaderboardData(callback) {
        this.readPlayerRankStats((err, entries) => {
            if (err) {
                console.warn('loadLeaderboardData: ' + JSON.stringify(err));
                if (callback) callback(null);
                return;
            }
            const toInt = (v) => {
                const n = parseInt(v, 10);
                return Number.isFinite(n) && n > 0 ? n : 0;
            };
            const rows = entries.map(([name, exps, pStats, achievements]) => {
                const totals = [];
                for (const a of achievements) totals[a.index] = toInt(a.total);
                for (let i = 0; i < totals.length; ++i) totals[i] = totals[i] || 0;
                return [name, toInt(exps[0]), toInt(pStats[0]), toInt(pStats[1]), totals];
            });
            if (callback) callback(rows);
        });
    }

    // Resolves once the startup data migrations have finished (rejects if
    // one failed) -- main.js waits for it before accepting connections.
    get migrationReady() {
        return this.db.migrationReady;
    }

    // Remember-me tokens (user/loginhandler.js handleMakeLoginToken /
    // handleLoginToken). Made under the account's token lock (see
    // revokeLoginTokens()).
    saveLoginToken(username, tokenHash, ttlSeconds, callback) {
        lockTokens(username, (release) => {
            this.writeLoginToken(username, tokenHash, ttlSeconds, (ok) => {
                release();
                callback(ok);
            });
        });
    }

    // callback(ok): the token belongs to `username` -- it is then renewed for
    // another ttlSeconds.
    useLoginToken(username, tokenHash, ttlSeconds, callback) {
        this.getLoginTokenOwner(tokenHash, (err, owner) => {
            if (err || owner !== username) {
                callback(false);
                return;
            }
            this.refreshLoginToken(username, tokenHash, ttlSeconds, () => {
                callback(true);
            });
        });
    }

    // Invite rate limit: drops sends older than windowMs, and if fewer than
    // `limit` remain, records this one (member = the invite code) -- the
    // check and the record under the account's invite lock, so two sends at
    // once can't both squeeze past the limit. callback(allowed,
    // countInWindow, oldestTimeInWindow); (false, -1, 0) on an error.
    reserveInviteSlot(username, now, windowMs, limit, member, callback) {
        lockInvites(username, (release) => {
            const fail = (err) => {
                release();
                console.warn('reserveInviteSlot: ' + err);
                callback(false, -1, 0);
            };
            this.readInviteLog(username, now - windowMs, (err, entries) => {
                if (err) return fail(err);
                const count = entries.length;
                if (count >= limit) {
                    release();
                    callback(false, count, count > 0 ? entries[0][1] : 0);
                    return;
                }
                this.addToInviteLog(username, member, now, windowMs, (err2) => {
                    if (err2) return fail(err2);
                    release();
                    callback(true, count + 1, 0);
                });
            });
        });
    }

    // Gives back a slot taken by reserveInviteSlot() (the invite couldn't be
    // saved).
    releaseInviteSlot(username, member) {
        lockInvites(username, (release) => {
            this.removeFromInviteLog(username, member, () => release());
        });
    }

    // Uses up an invite code: callback(fields) for a real invite (one with an
    // inviter), else callback(null).
    takeInvite(code, callback) {
        this.takeInviteRecord(code, (data) => {
            callback(data && typeof data === 'object' && data.inviter ? data : null);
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

    // Data maintenance from the userserver console (console/commands.js);
    // the migrations themselves are in database/redis/migrations/.
    resetLegacyLooksToDefault(callback) {
        this.db.resetLegacyLooksToDefault(callback);
    }

    wipeAllNewQuests(callback) {
        this.db.wipeAllNewQuests(callback);
    }

    wipeAllQuests(callback) {
        this.db.wipeAllQuests(callback);
    }

    migrateXpLevels(mode, isOnline, callback) {
        this.db.migrateXpLevels(mode, isOnline, callback);
    }

    undoXpLevels(isOnline, callback) {
        this.db.undoXpLevels(isOnline, callback);
    }

    clearXpLevelsBackup(callback) {
        this.db.clearXpLevelsBackup(callback);
    }

    getXpLevelsStartup(callback) {
        this.db.getXpLevelsStartup(callback);
    }

    setXpLevelsStartup(enabled, callback) {
        this.db.setXpLevelsStartup(enabled, callback);
    }

    storageFormatStatus(callback) {
        this.db.storageFormatStatus(callback);
    }

    migrateToReadableFormat(callback) {
        this.db.migrateToReadableFormat(callback);
    }

    migrateToLegacyFormat(callback) {
        this.db.migrateToLegacyFormat(callback);
    }

    // Rollback only: saved achievements from running totals back to rank +
    // count (database/redis/migrations/achievementtotals.js).
    achievementTotalsDown(callback) {
        this.db.achievementTotalsDown(callback);
    }

    // After changing achievements.json: the XP given for every achievement set
    // to what the new rules pay, with no XP given (migrations/achievementtotals.js).
    achievementXpRebase(callback) {
        this.db.achievementXpRebase(callback);
    }

    // ------------------------------------------------------------------
    // STORAGE -- which collections and fields hold what, and how values are
    // encoded (./storageformat.js). Everything above reaches the database
    // through these methods; they use only the generic calls of the
    // database handler (redis/redis.js), so another database needs only
    // those calls. Collections: user, player, invite, worldLooks, bans
    // (records); worldAuctions, worldGuilds, loginToken, playerNameLock
    // (values); usernames, playerNames, userLoginTokens, renameEmailQueue,
    // worldAuctionsLegacy (sets); inviteLog (sorted set).

    // --- names: "usernames" / "playerNames" sets of every account / character.
    hasUsername(name, callback) {
        this.db.setHas('usernames', null, name, callback);
    }

    listUsernames(callback) {
        this.db.setMembers('usernames', null, callback);
    }

    hasPlayerName(name, callback) {
        this.db.setHas('playerNames', null, name, callback);
    }

    listPlayerNames(callback) {
        this.db.setMembers('playerNames', null, callback);
    }

    // Claims a username (only one account can add it). callback(name, ok, err).
    reserveUsername(name, callback) {
        this.db.setAdd('usernames', null, name, (err, added) => {
            if (callback) callback(name, !err && !!added, err);
        });
    }

    unreserveUsername(name, callback) {
        this.db.setRemove('usernames', null, name, (err) => {
            if (callback) callback(name, !err, err);
        });
    }

    // Short-lived claim on a new character name while it is being created
    // (case-insensitive). callback(name, ok, err).
    reservePlayerNameLock(name, ttlSeconds, callback) {
        this.db.setValue(
            'playerNameLock',
            name.toLowerCase(),
            '1',
            { onlyIfNew: true, ttlMs: ttlSeconds * 1000 },
            (err, stored) => {
                if (callback) callback(name, !err && !!stored, err);
            }
        );
    }

    // --- account records ("user")
    // A new account's whole record (data: see createUserValues()).
    // callback(username, data, err).
    writeUserInfo(username, data, callback) {
        this.db.batch(
            [
                ['setAdd', 'usernames', null, username],
                ['setFields', 'user', username, {
                    username: username,
                    hash: data[0],
                    salt: data[1],
                    banTime: data[2],
                    banDuration: data[3],
                    lastLoginTime: data[4],
                    membership: data[5],
                    players: nameListCodec.write(data[6] || []),
                    gems: data[7],
                    [appearancesField]: appearancesCodec.encode(data[8]),
                    ipAddresses: ipListCodec.write(data[9] || []),
                    bank_gold: data[10],
                    bank: itemsCodec.write(data[11] || []),
                    email: data[12] || '',
                    guest: data[13] ? 1 : 0
                }]
            ],
            (err) => {
                if (err) console.error('writeUserInfo u:' + username + ': ' + err);
                if (callback) callback(username, data, err || null);
            }
        );
    }

    // The account part of a gameserver save: [gems, looks, bank gold].
    // callback(username, playerName, data, err).
    writePlayerUserInfo(username, playerName, data, callback) {
        this.db.batch(
            [
                ['setAdd', 'usernames', null, username],
                ['setFields', 'user', username, {
                    gems: data[0],
                    [appearancesField]: appearancesCodec.encode(data[1])
                }],
                ['deleteFields', 'user', username, [legacyLooksField]],
                ['setFields', 'user', username, { bank_gold: data[2] }]
            ],
            (err) => {
                if (err) console.error('writePlayerUserInfo u:' + username + ': ' + err);
                if (callback) callback(username, playerName, data, err || null);
            }
        );
    }

    // The whole account record, decoded (userRecordFromStored()), with the
    // staged "gemsoffline" credit cleared (loadUser() folds it into gems) and
    // the account's entry in the userserver-wide ban list as userBanTime.
    // callback(username, data), or callback(username, null) on an error or
    // a missing record.
    loadUserInfo(username, callback) {
        this.db.batch(
            [
                ['getRecord', 'user', username],
                ['deleteFields', 'user', username, ['gemsoffline']],
                ['getField', 'bans', null, username]
            ],
            (err, raw) => {
                if (err || !Array.isArray(raw)) {
                    console.error('loadUserInfo ' + username + ': ' + err);
                    if (callback) callback(username, null);
                    return;
                }
                const data = userRecordFromStored(raw[0]);
                if (data === null || !(typeof data === 'object')) {
                    if (callback) callback(username, null);
                    return;
                }
                data.userBanTime = raw[2];
                if (callback) callback(username, data);
            }
        );
    }

    // [gems, looks, admin] for a gameserver load; callback(username, data),
    // or callback(username, null) on an error.
    readPlayerUserInfo(username, callback) {
        this.db.getFields('user', username, ['gems', appearancesField, 'admin', legacyLooksField], (err, raw) => {
            if (err || !Array.isArray(raw)) {
                console.error('readPlayerUserInfo ' + username + ': ' + err);
                if (callback) callback(username, null);
                return;
            }
            if (callback) callback(username, [raw[0], userLooksFromStored(raw[1], raw[3]), raw[2]]);
        });
    }

    savePassword(username, hash, salt) {
        this.db.setFields('user', username, { hash: hash, salt: salt });
    }

    userExists(username, callback) {
        this.db.exists('user', username, callback);
    }

    setUserAdminFlag(username, flag, callback) {
        if (flag) this.db.setFields('user', username, { admin: '1' }, callback);
        else this.db.deleteFields('user', username, ['admin'], callback);
    }

    deleteUserRecord(username, callback) {
        this.db.remove('user', username, (err) => {
            if (callback) callback(username, !err, err);
        });
    }

    renameUserRecord(oldName, newName, callback) {
        this.db.rename('user', oldName, newName, (err, renamed) => {
            if (callback) callback(!err && renamed, err);
        });
    }

    // The account's characters: callback(username, names) -- null on an
    // error (not []: an empty list would look like an account with no
    // characters, and createPlayerNameInUser() would then save a list
    // holding only the new one).
    getUserPlayerNames(username, callback) {
        this.db.getField('user', username, 'players', (err, reply) => {
            if (err) {
                console.error('getUserPlayerNames ' + username + ': ' + err);
                if (callback) callback(username, null);
                return;
            }
            if (callback) callback(username, nameListCodec.toArray(reply));
        });
    }

    setUserPlayerNames(username, names, callback) {
        this.db.setFields('user', username, { players: nameListCodec.write(names) }, (err) => {
            if (callback) callback(username, !err, err);
        });
    }

    setUserIpAddresses(username, addresses, callback) {
        this.db.setFields('user', username, { ipAddresses: ipListCodec.write(addresses) }, (err) => {
            if (callback) callback(username, !err, err);
        });
    }

    setUserEmail(username, email, callback) {
        this.db.setFields('user', username, { email: email }, (err) => {
            if (callback) callback(username, !err, err);
        });
    }

    setUserLastLoginTime(username, value, callback) {
        this.db.setFields('user', username, { lastLoginTime: value }, (err) => {
            if (callback) callback(username, !err, err);
        });
    }

    // Sets several account fields together. callback(ok, err).
    setUserFields(username, fields, callback) {
        this.db.batch([['setFields', 'user', username, fields]], (err) => {
            if (callback) callback(!err, err);
        });
    }

    deleteUserFields(username, fields, callback) {
        this.db.deleteFields('user', username, fields, (err) => {
            if (callback) callback(!err, err);
        });
    }

    // [email, notices] as stored.
    readUserEmailAndNotices(username, callback) {
        this.db.getFields('user', username, ['email', 'notices'], callback);
    }

    readNotices(username, callback) {
        this.db.getField('user', username, 'notices', callback);
    }

    writeNotices(username, notices, callback) {
        this.db.setFields('user', username, { notices: JSON.stringify(notices) }, callback);
    }

    readUserGems(username, callback) {
        this.db.getField('user', username, 'gems', callback);
    }

    writeUserGems(username, value, callback) {
        this.db.setFields('user', username, { gems: value }, callback);
    }

    // Staged gems credit/debit (folded into gems at the next login): one
    // atomic increment of "gemsoffline", left unclamped -- it's a signed
    // delta, not a balance.
    addUserGemsOffline(username, amount) {
        console.info('addUserGemsOffline: ' + username + ' ' + amount);
        this.db.incrementField('user', username, 'gemsoffline', amount, (err) => {
            if (err) console.warn('addUserGemsOffline: save error, ' + JSON.stringify(err));
        });
    }

    // Accounts renamed by the name cleanup, waiting for their e-mail
    // (renamenotices.js). callback(names).
    loadRenameEmailQueue(callback) {
        this.db.setMembers('renameEmailQueue', null, (err, names) => {
            callback(err ? [] : names || []);
        });
    }

    removeFromRenameEmailQueue(username, callback) {
        this.db.setRemove('renameEmailQueue', null, username, () => {
            if (callback) callback();
        });
    }

    // --- character records ("player")
    deletePlayerRecord(playerName, callback) {
        this.db.batch(
            [
                ['remove', 'player', playerName],
                ['setRemove', 'playerNames', null, playerName]
            ],
            (err) => {
                if (callback) callback(playerName, !err, err);
            }
        );
    }

    // The character-select summary: callback(playerName, err, [name, map,
    // exps, colors, sprites]) -- all but the name decoded.
    getPlayerSummaryFields(playerName, callback) {
        const fields = ['name', 'map', 'exps', 'colors', 'sprites'];
        this.db.getFields('player', playerName, fields, (err, reply) => {
            if (Array.isArray(reply)) {
                reply = reply.map((v, i) => (i === 0 ? v : readPlayerField(fields[i], v)));
            }
            if (callback) callback(playerName, err, reply);
        });
    }

    // The character record for a gameserver load, decoded, with the staged
    // "goldoffline" credit taken out (cleared) and the account's bank gold.
    // callback(playerName, data) or callback(playerName, null) on an error.
    readPlayerInfo(username, playerName, callback) {
        this.db.deleteFields('player', playerName, ['skillSlots']);

        this.db.batch(
            [
                ['getFields', 'player', playerName, ['name', 'map', 'stats', 'exps', 'gold_0']],
                ['getField', 'user', username, 'bank_gold'],
                ['takeField', 'player', playerName, 'goldoffline'],
                ['getFields', 'player', playerName, ['skills', 'pStats', 'sprites', 'colors', 'shortcuts', 'completeQuests', 'daily']]
            ],
            (err, raw) => {
                if (err || !Array.isArray(raw)) {
                    console.error('readPlayerInfo ' + playerName + ': ' + err);
                    if (callback) callback(playerName, null);
                    return;
                }
                const [[name, map, stats, exps, gold0], bankGold, goldOffline, [skills, pStats, sprites, colors, shortcuts, completeQuests, daily]] = raw;
                const result = {
                    name,
                    map: readPlayerField('map', map),
                    stats: readPlayerField('stats', stats),
                    exps: readPlayerField('exps', exps),
                    gold: gold0,
                    bankGold: bankGold,
                    skills: readPlayerField('skills', skills),
                    pStats: readPlayerField('pStats', pStats),
                    sprites: readPlayerField('sprites', sprites),
                    colors: readPlayerField('colors', colors),
                    shortcuts: shortcutsCodec.read(shortcuts),
                    completeQuests: completeQuestsCodec.read(completeQuests),
                    // null: none saved -- the gameserver starts a new day
                    daily: dailyCodec.read(daily),
                    goldOffline
                };
                if (callback) callback(playerName, result);
            }
        );
    }

    // The character part of a gameserver save. callback(playerName, err).
    writePlayerInfo(playerName, info, callback) {
        this.db.batch(
            [
                ['setAdd', 'playerNames', null, info.name],
                ['setFields', 'player', playerName, {
                    name: info.name,
                    map: writePlayerField('map', info.map),
                    stats: writePlayerField('stats', info.stats),
                    exps: writePlayerField('exps', info.exps),
                    gold_0: info.gold,
                    skills: writePlayerField('skills', info.skills),
                    pStats: writePlayerField('pStats', info.pStats),
                    sprites: writePlayerField('sprites', info.sprites),
                    colors: writePlayerField('colors', info.colors),
                    shortcuts: shortcutsCodec.write(info.shortcuts),
                    completeQuests: completeQuestsCodec.write(info.completeQuests),
                    // Daily tasks (gameserver world/dailytasks.js); an older
                    // gameserver sends none -- keep what is stored then.
                    ...(info.daily ? { daily: dailyCodec.write(info.daily) } : {})
                }]
            ],
            (err) => {
                if (err) console.error('writePlayerInfo p:' + playerName + ': ' + err);
                if (callback) callback(playerName, err || null);
            }
        );
    }

    readPlayerGold(playerName, type, callback) {
        this.db.getField('player', playerName, 'gold_' + type, callback);
    }

    writePlayerGold(playerName, type, value, callback) {
        this.db.setFields('player', playerName, { ['gold_' + type]: value }, callback);
    }

    // Staged gold credit (an auction sale while the seller was away), folded
    // into gold_0 at the next load (loadPlayerInfo()): one atomic increment
    // of "goldoffline", left unclamped -- it's a delta, not a balance.
    addPlayerGoldOffline(playerName, goldAmount) {
        console.info('addPlayerGoldOffline: ' + playerName + ' ' + goldAmount);
        this.db.incrementField('player', playerName, 'goldoffline', goldAmount, (err) => {
            if (err) console.warn('addPlayerGoldOffline: save error, ' + JSON.stringify(err));
        });
    }

    // Inventory (storeType "inventory") or equipment ("equipment").
    // callback(playerName, items), or null on an error (an empty list would
    // be saved back over the real items).
    loadItems(playerName, type, storeType, callback) {
        this.db.getField('player', playerName, storeType, (err, data) => {
            if (err) {
                console.error('loadItems p:' + playerName + ' ' + storeType + ': ' + err);
                if (callback) callback(playerName, null);
                return;
            }
            if (!data || data === '') data = '[]';
            if (callback) callback(playerName, readPlayerField(storeType, data));
        });
    }

    // callback(playerName, err) always runs.
    saveItems(playerName, type, storeType, data, callback) {
        console.info('saveItems: p:' + playerName + ' ' + storeType);
        this.db.setFields('player', playerName, { [storeType]: writePlayerField(storeType, data) }, (err) => {
            if (err) console.error('saveItems p:' + playerName + ' ' + storeType + ': ' + err);
            if (callback) callback(playerName, err || null);
        });
    }

    saveQuests(playerName, data, callback) {
        this.db.setFields('player', playerName, { newquests: writePlayerField('newquests', data) }, (err) => {
            if (err) console.error('saveQuests p:' + playerName + ': ' + err);
            if (callback) callback(playerName, err || null);
        });
    }

    // callback(playerName, quests), or null on an error.
    loadQuests(playerName, callback) {
        this.db.getField('player', playerName, 'newquests', (err, data) => {
            if (err) {
                console.error('loadQuests p:' + playerName + ': ' + err);
                if (callback) callback(playerName, null);
                return;
            }
            if (!data || data === '') data = '[]';
            if (callback) callback(playerName, readPlayerField('newquests', data));
        });
    }

    saveAchievements(playerName, data, callback) {
        this.db.setFields('player', playerName, { achievements: writePlayerField('achievements', data) }, (err) => {
            if (err) console.error('saveAchievements p:' + playerName + ': ' + err);
            if (callback) callback(playerName, err || null);
        });
    }

    // callback(playerName, achievements), or null on an error.
    loadAchievements(playerName, callback) {
        this.db.getField('player', playerName, 'achievements', (err, data) => {
            if (err) {
                console.error('loadAchievements p:' + playerName + ': ' + err);
                if (callback) callback(playerName, null);
                return;
            }
            if (callback) callback(playerName, readPlayerField('achievements', data));
        });
    }

    // --- banks: the account's shared bank, or (accounts the bank merge
    // left alone) each character's own -- see loadUserBank().
    // callback(err, items or null) -- null when the account has no shared bank.
    readAccountBank(username, callback) {
        this.db.getField('user', username, 'bank', (err, data) => {
            if (err) return callback(err);
            callback(null, data != null ? itemsCodec.read(data) : null);
        });
    }

    // callback(err, items) -- [] when the character has none.
    readCharacterBank(playerName, callback) {
        this.db.getField('player', playerName, 'bank', (err, data) => {
            if (err) return callback(err);
            callback(null, itemsCodec.read(data));
        });
    }

    writeAccountBank(username, items, callback) {
        this.db.setFields('user', username, { bank: itemsCodec.write(items) }, callback);
    }

    writeCharacterBank(playerName, items, callback) {
        this.db.setFields('player', playerName, { bank: itemsCodec.write(items) }, callback);
    }

    // --- CrazyGames accounts (user/crazygames.js): "crazyGamesUser" (CrazyGames
    // userId -> username) and the account's "crazygames" field (that userId).

    // callback(username or null, err)
    getCrazyGamesAccount(cgUserId, callback) {
        this.db.getValue('crazyGamesUser', cgUserId, (err, name) => {
            callback(err ? null : name || null, err);
        });
    }

    // Links only when neither the CrazyGames user nor the account is linked
    // yet. callback(ok)
    linkCrazyGames(cgUserId, username, callback) {
        this.db.getField('user', username, 'crazygames', (err, existing) => {
            if (err || existing) {
                callback(false);
                return;
            }
            this.db.setValue('crazyGamesUser', cgUserId, username, { onlyIfNew: true }, (err2, stored) => {
                if (err2 || !stored) {
                    callback(false);
                    return;
                }
                this.db.setFields('user', username, { crazygames: cgUserId }, (err3) => {
                    if (err3) this.db.remove('crazyGamesUser', cgUserId, () => {});
                    callback(!err3);
                });
            });
        });
    }

    // After the account was renamed (SAVE ACCOUNT): point its CrazyGames link
    // at the new name.
    relinkCrazyGames(username) {
        this.db.getField('user', username, 'crazygames', (err, cgUserId) => {
            if (!err && cgUserId) this.db.setValue('crazyGamesUser', cgUserId, username, {}, () => {});
        });
    }

    // Before the account is deleted: free its CrazyGames user (who gets a new
    // account on their next CrazyGames login). Read before the delete, which
    // the single Redis connection runs after this read.
    unlinkCrazyGames(username) {
        this.db.getField('user', username, 'crazygames', (err, cgUserId) => {
            if (!err && cgUserId) this.db.remove('crazyGamesUser', cgUserId, () => {});
        });
    }

    // --- remember-me tokens: "loginToken" (token hash -> username, expires)
    // and "userLoginTokens" (an account's token hashes).
    writeLoginToken(username, tokenHash, ttlSeconds, callback) {
        this.db.batch(
            [
                ['setValue', 'loginToken', tokenHash, username, { ttlMs: ttlSeconds * 1000 }],
                ['setAdd', 'userLoginTokens', username, tokenHash],
                ['expire', 'userLoginTokens', username, ttlSeconds * 1000]
            ],
            (err) => callback(!err)
        );
    }

    getLoginTokenOwner(tokenHash, callback) {
        this.db.getValue('loginToken', tokenHash, callback);
    }

    refreshLoginToken(username, tokenHash, ttlSeconds, callback) {
        this.db.batch(
            [
                ['expire', 'loginToken', tokenHash, ttlSeconds * 1000],
                ['expire', 'userLoginTokens', username, ttlSeconds * 1000]
            ],
            () => callback()
        );
    }

    listLoginTokens(username, callback) {
        this.db.setMembers('userLoginTokens', username, callback);
    }

    deleteLoginTokens(username, tokenHashes, callback) {
        this.db.batch(
            [
                ...tokenHashes.map((h) => ['remove', 'loginToken', h]),
                ['remove', 'userLoginTokens', username]
            ],
            () => callback()
        );
    }

    // --- invites: "invite" records (expire), each account's "inviteLog" of
    // send times (the rate limit), and fields on the account.
    // fields: { inviter, ... }. callback(ok).
    saveInvite(code, fields, ttlSeconds, callback) {
        this.db.batch(
            [
                ['setFields', 'invite', code, fields],
                ['expire', 'invite', code, ttlSeconds * 1000]
            ],
            (err) => callback(!err)
        );
    }

    // Reads and deletes the invite together, so it can only be used once.
    // callback(fields as stored, or null).
    takeInviteRecord(code, callback) {
        this.db.takeRecord('invite', code, (err, data) => {
            callback(err ? null : data);
        });
    }

    // The inviter's details for the invite checks (invites.js):
    // callback({ username, ipAddresses, guest }) or callback(null).
    loadInviterInfo(username, callback) {
        this.db.getFields('user', username, ['username', 'ipAddresses', 'guest'], (err, reply) => {
            if (err || !Array.isArray(reply) || !reply[0]) {
                callback(null);
                return;
            }
            callback({
                username: String(reply[0]),
                ipAddresses: ipListCodec.toArray(reply[1]),
                guest: String(reply[2]) === '1'
            });
        });
    }

    addInviteJoined(username) {
        this.db.incrementField('user', username, 'invites_joined', 1);
    }

    // Takes (reads and clears) who invited this account: callback(inviter or
    // null). Cleared, so the reward is only given once.
    takeInviteReward(username, callback) {
        this.db.takeField('user', username, 'invitedBy', (err, inviter) => {
            if (err) {
                console.warn('takeInviteReward: ' + JSON.stringify(err));
                callback(null);
                return;
            }
            callback(inviter ? String(inviter) : null);
        });
    }

    // The account's sends after dropping those at or before olderThan:
    // callback(err, [[code, time], ...]) oldest first.
    readInviteLog(username, olderThan, callback) {
        this.db.batch(
            [
                ['sortedRemoveUpTo', 'inviteLog', username, olderThan],
                ['sortedRange', 'inviteLog', username]
            ],
            (err, results) => {
                if (err) return callback(err);
                callback(null, results[1]);
            }
        );
    }

    addToInviteLog(username, member, time, ttlMs, callback) {
        this.db.batch(
            [
                ['sortedAdd', 'inviteLog', username, time, member],
                ['expire', 'inviteLog', username, ttlMs]
            ],
            (err) => callback(err)
        );
    }

    removeFromInviteLog(username, member, callback) {
        this.db.sortedRemove('inviteLog', username, member, callback);
    }

    // --- world data, per world key
    // callback(err, auctions) -- the readable list, or the old set of
    // comma-joined records if that's all there is.
    readAuctions(worldKey, callback) {
        this.db.getValue('worldAuctions', worldKey, (err, raw) => {
            if (err) return callback(err);
            if (typeof raw === 'string') return callback(null, auctionCodec.read(raw));
            this.db.setMembers('worldAuctionsLegacy', worldKey, (err2, reply) => {
                if (err2) return callback(err2);
                callback(null, reply.map((rec) => auctionCodec.fromCsv(rec)));
            });
        });
    }

    // Replaces the world's auction list (and drops the old set).
    // callback(worldKey, results, err).
    saveAuctions(worldKey, data, callback) {
        console.info('saveAuctions: ' + JSON.stringify(data));
        this.db.batch(
            [
                ['setValue', 'worldAuctions', worldKey, auctionCodec.write(data)],
                ['remove', 'worldAuctionsLegacy', worldKey]
            ],
            (err, results) => {
                if (err) console.error('saveAuctions: ' + JSON.stringify(err));
                if (callback) callback(worldKey, results, err || null);
            }
        );
    }

    // callback(err, prices or null when none are saved).
    readLooks(worldKey, callback) {
        this.db.getField('worldLooks', worldKey, 'prices', (err, reply) => {
            if (err) return callback(err);
            callback(null, reply ? pricesCodec.read(reply) : null);
        });
    }

    // callback(worldKey, number of new fields, err).
    saveLooks(worldKey, looks, callback) {
        this.db.batch(
            [
                ['remove', 'worldLooks', worldKey],
                ['setFields', 'worldLooks', worldKey, { prices: pricesCodec.write(looks) }]
            ],
            (err, results) => {
                if (err) console.error('saveLooks: ' + JSON.stringify(err));
                if (callback) callback(worldKey, err ? null : results[1], err || null);
            }
        );
    }

    // callback(err, json) -- '' when the world has none saved.
    readGuilds(worldKey, callback) {
        this.db.getValue('worldGuilds', worldKey, (err, reply) => {
            if (err) return callback(err);
            callback(null, typeof reply === 'string' ? reply : '');
        });
    }

    // callback(worldKey, stored, err).
    saveGuilds(worldKey, json, callback) {
        this.db.setValue('worldGuilds', worldKey, json, (err, stored) => {
            if (err) console.error('saveGuilds: ' + JSON.stringify(err));
            if (callback) callback(worldKey, stored, err || null);
        });
    }

    // --- ranking stats: callback(err, [[name, exps list, pStats list,
    // achievements ([{ index, total }])], ...])
    // for every character with a record. Read in batches of 500 so one huge
    // batch doesn't hold the database for the whole player base at once.
    readPlayerRankStats(callback) {
        const BATCH = 500;
        this.db.setMembers('playerNames', null, (err, names) => {
            if (err || !Array.isArray(names)) return callback(err || new Error('no character list'));
            const entries = [];
            const next = (start) => {
                if (start >= names.length) return callback(null, entries);
                const batch = names.slice(start, start + BATCH);
                const calls = [];
                for (const name of batch) {
                    calls.push(['getField', 'player', name, 'exps']);
                    calls.push(['getField', 'player', name, 'pStats']);
                    calls.push(['getField', 'player', name, 'achievements']);
                }
                this.db.batch(calls, (err2, replies) => {
                    if (err2 || !Array.isArray(replies)) return callback(err2 || new Error('no replies'));
                    for (let i = 0; i < batch.length; ++i) {
                        const exps = replies[i * 3];
                        if (exps === null || typeof exps === 'undefined') continue; // no record
                        let achievements = [];
                        try {
                            achievements = readPlayerField('achievements', replies[i * 3 + 2]);
                        } catch (e) {
                            achievements = []; // unreadable: no achievement rankings for this one
                        }
                        entries.push([
                            batch[i],
                            expsCodec.toArray(exps) || [],
                            pStatsCodec.toArray(replies[i * 3 + 1]) || [],
                            achievements
                        ]);
                    }
                    next(start + BATCH);
                });
            };
            next(0);
        });
    }

    // --- bans: one "bans" record, username -> ban end time (ms).
    readBans(callback) {
        this.db.getRecord('bans', null, callback);
    }

    deleteBans(usernames) {
        this.db.deleteFields('bans', null, usernames);
    }

    // active: [[username, banTime], ...], lifted: [username, ...] -- in one
    // batch. callback(err, number of new bans).
    writeBans(active, lifted, callback) {
        const calls = [];
        if (active.length > 0) {
            calls.push(['setFields', 'bans', null, Object.fromEntries(active.map(([u, t]) => [u, String(t)]))]);
        }
        if (lifted.length > 0) calls.push(['deleteFields', 'bans', null, lifted]);
        this.db.batch(calls, (err, results) => {
            if (err) console.error('writeBans: ' + JSON.stringify(err));
            callback(err || null, !err && active.length > 0 ? results[0] : 0);
        });
    }

    // --- drop-off counters (../funnel.js, which holds the rules): a
    // "funnelDay" record per day (step -> count), a "funnelAccount" record per
    // new account (day -> the day it was made, step -> the day it got there)
    // and a "funnelVisitors" set per day (hashed addresses).

    // A visitor's hashed address on `day`; callback(err, true if it is the
    // first visit that day). The day's set is deleted after keepMs.
    funnelAddVisitor(day, visitorId, keepMs, callback) {
        this.db.setAdd('funnelVisitors', day, visitorId, (err, added) => {
            if (err) return callback(err);
            if (added > 0) this.db.expire('funnelVisitors', day, keepMs);
            callback(null, added > 0);
        });
    }

    // Adds 1 to each of `steps` on `day`.
    funnelCount(day, steps) {
        this.db.batch(steps.map((step) => ['incrementField', 'funnelDay', day, step, 1]));
    }

    // callback(err, the day the account was made or null, the day it reached `step` or null)
    funnelAccountStep(username, step, callback) {
        this.db.getFields('funnelAccount', username, ['day', step], (err, r) => {
            if (err) return callback(err);
            callback(null, r[0] || null, r[1] || null);
        });
    }

    // Marks `step` reached on `day`; callback(err, true if it wasn't already).
    // The record is deleted after keepMs (counted from when it was made).
    funnelSetAccountStep(username, step, day, keepMs, callback) {
        this.db.setFieldIfNew('funnelAccount', username, step, day, (err, isNew) => {
            if (err) return callback(err);
            if (isNew && step === 'day') this.db.expire('funnelAccount', username, keepMs);
            callback(null, isNew);
        });
    }

    // SAVE ACCOUNT renamed the account: its record goes with it.
    funnelRenameAccount(oldName, newName, callback) {
        this.db.rename('funnelAccount', oldName, newName, callback);
    }

    // callback(err, [{ step: count, ... } or null, ...]) for each of `days`.
    funnelReadDays(days, callback) {
        this.db.batch(days.map((d) => ['getRecord', 'funnelDay', d]), callback);
    }
}

export default DatabaseLogic;
