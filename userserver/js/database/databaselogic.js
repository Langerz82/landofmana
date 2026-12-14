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
// account/player *business logic* layer -- registration and login
// orchestration, player creation, and data sanitization decisions -- as
// opposed to redis.js, which is now just the data store/retrieval layer
// (plain Redis reads/writes, plus the Redis-native atomic primitives this
// class calls into rather than reimplementing). See the REFACTOR comment
// at the top of redis.js for the full split rationale, especially why a
// few operations (username/player-name reservation, gold updates) stay as
// atomic primitives in redis.js instead of moving here.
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
// Instantiated once in main.js (right after `DBH` is created, and published
// as context.js's DBLogic), taking the `DBH` instance via constructor
// injection so it only ever talks to Redis through DatabaseHandler's public
// methods -- never a raw client.

import { Types, Utils, AppearanceData } from '../common.js';
import { worldHandlers, users } from '../context.js';
import { redeemInvite } from '../invites.js';
import { recordAccountFrom } from '../user/limits.js';
import { SPRITE_FIELDS } from './redis/storageformat.js';

// Gems cap -- matches redis.js's gemsMax (see that constant's comment for
// why gems has no format.js wire-level equivalent to source this from, the
// way playerGoldMax there does). Duplicated here rather than reached into
// redis.js for the same reason redis.js's own small cross-cutting constants
// stay local to each file. Used by loadUserData() below to keep the
// in-memory gems value this method hands back within range.
const gemsMax = 999999999;

// Free gems a new account starts with. Guest accounts get them when they're
// saved as a real account instead (upgradeGuest below).
const NEW_ACCOUNT_GEMS = 2000;

// Gold cap -- matches redis.js's/format.js's playerGoldMax. Duplicated here
// for the same reason gemsMax above is. Used by loadPlayerInfo() below to
// keep the in-memory gold_0 value this method hands back within range.
const playerGoldMax = 999999999;

class DatabaseLogic {
    constructor(dbh) {
        this.dbh = dbh;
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
        this.dbh.ExistsUsername(user.name, (name, res) => {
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

            this.dbh.reserveUsername(user.name, (name, added, err) => {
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

                this.dbh.saveUserInfo(user.name, data, (username, data, err) => {
                    // The account record didn't save: undo the half-made
                    // account (so the name isn't left taken) and tell the client.
                    if (err) {
                        this.dbh.deleteUserRecord(user.name);
                        this.dbh.unreserveUsername(user.name);
                        user.endAuthAttempt();
                        user.connection.send([Types.UserMessages.UC_ERROR, 'servererror']);
                        return;
                    }
                    if (!user.isGuest) recordAccountFrom(user.remoteIp());
                    user.hasLoggedIn = true;
                    users.set(user.name, user);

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
        this.dbh.ExistsUsername(newName, (name, exists) => {
            if (exists) {
                user.handleUsernameTaken();
                return;
            }
            this.dbh.reserveUsername(newName, (name, added, err) => {
                if (err || !added) {
                    user.handleUsernameTaken();
                    return;
                }
                this.dbh.renameUserRecord(oldName, newName, (renamed, err2) => {
                    if (!renamed) {
                        console.error(
                            'DatabaseLogic.upgradeGuest - rename ' + oldName +
                                ' -> ' + newName + ' failed: ' + JSON.stringify(err2)
                        );
                        this.dbh.unreserveUsername(newName);
                        done('upgradefail');
                        return;
                    }
                    this.dbh.unreserveUsername(oldName);
                    this.dbh.setUserFields(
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
                            this.dbh.modifyGems(newName, NEW_ACCOUNT_GEMS);
                            user.gems = Math.min(user.gems + NEW_ACCOUNT_GEMS, gemsMax);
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
        this.dbh.ExistsUsername(username, (name, res) => {
            if (!res) {
                callback(null);
                return;
            }
            // FIX: was loadUserInfo(), which also clears the staged
            // "gemsoffline" credit (it's meant for logins, which fold it into
            // "gems") -- so a forgot-password request silently threw away any
            // gems waiting for the account (admin credits, invite rewards).
            this.dbh.loadUserEmailAndNotices(username, (email) => {
                callback(email ? String(email) : '');
            });
        });
    }

    // Settings window (user/accounthandler.js handleUpdateEmail): callback(ok).
    saveUserEmail(username, email, callback) {
        this.dbh.setUserEmail(username, email, (name, ok) => callback(ok));
    }

    removeUser(user) {
        this.dbh.loadUserInfo(user.name, (username, data) => {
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
                        this.dbh.deletePlayerRecord(playerNames[i]);
                    }
                    this.dbh.deleteUserRecord(user.name);
                    this.dbh.unreserveUsername(user.name);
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
        this.dbh.ExistsUsername(user.name, (name, res) => {
            if (!res) {
                user.endAuthAttempt();
                user.connection.send([
                    Types.UserMessages.UC_ERROR,
                    'invalidlogin'
                ]);
                return;
            }

            this.dbh.loadUserInfo(user.name, (username, data) => {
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
                        this.dbh.setUserIpAddresses(user.name, known.concat(ipAddress));
                    }
                    this.dbh.setUserLastLoginTime(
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
            this.dbh.modifyGems(user.name, offlineGems);
        }

        // FIX: clamp the in-memory gems value into [0, gemsMax] here.
        // redis.js's modifyGems() (just called above) already self-corrects
        // the persisted "gems" field the same way once its HINCRBY comes
        // back out of range, but that correction is a separate
        // fire-and-forget write landing asynchronously -- without also
        // clamping `data.gems`, this method could still hand back (and this
        // session could act on immediately, or later re-persist via
        // saveUserInfo()/savePlayerUserInfo() in redis.js, which write
        // whatever "gems" value they're given with no clamp of their own)
        // an out-of-range value for the window before that correction
        // lands, or whenever `data.gems` starts out-of-range for a reason
        // other than this `offlineGems` fold (e.g. a value written directly
        // to Redis some other way).
        data.gems = Math.max(0, Math.min(data.gems, gemsMax));

        // REFACTOR: reads "looks_b64" now, not "looks2" -- redis.js's
        // loadUserInfo() (this method's caller, via loadUser() above) HGETALLs
        // u:<username>, whose appearance field database/redis/migrations/'s
        // migrateLooksToBase64() has already converted to "looks_b64" (the new
        // bit-packed-then-base64 Utils.BinArrayToBase64()/Base64ToBinArray()
        // format, shared/js/utils.js) for every account by the time this can
        // run -- main.js awaits DBH.migrationReady before accepting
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
        this.dbh.getUserPlayerNames(username, (username, reply) => {
            callback(Array.isArray(reply) && reply.includes(playerName));
        });
    }

    createPlayerNameInUser(username, playerName, callback) {
        // Create Player Name in User account.
        this.dbh.getUserPlayerNames(username, (username, reply) => {
            // Couldn't read the list: don't save one holding only the new
            // character over the account's real list.
            if (reply === null) {
                console.error(
                    'DatabaseLogic.createPlayerNameInUser: could not read ' + username +
                        "'s characters -- " + playerName + ' not added to the list.'
                );
                if (callback) callback();
                return;
            }
            const db_players = reply.slice();
            if (!db_players.includes(playerName)) {
                db_players.push(playerName);
                this.dbh.setUserPlayerNames(username, db_players);
            }
            if (callback) {
                callback();
            }
        });
    }

    sendPlayers(user) {
        this.dbh.getUserPlayerNames(user.name, (username, reply) => {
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
                this.dbh.getPlayerSummaryFields(listedName, (playerName, err, reply) => {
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
        this.dbh.ExistsPlayerName(playerName, (name, res) => {
            if (res) {
                if (callback) {
                    callback(playerName, false);
                }
                return;
            }

            this.dbh.reservePlayerNameLock(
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
        this.dbh.loadPlayerUserInfo(user.name, (username, data) => {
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
    //   - The other direct mutation path, redis.js's modifyGold() HINCRBY, is
    //     now called from this class's own loadPlayerInfo() below (persisting
    //     whatever was staged in "goldoffline" -- addPlayerGoldOffline() --
    //     straight to gold_0 once it's read back out at load time). The
    //     amount passed there can be negative ("goldoffline" is an
    //     unclamped signed staging delta -- see that function's NOTE
    //     comment), but that no longer matters: modifyGold() now clamps
    //     gold_0/gold_1 into [0, playerGoldMax] itself after every HINCRBY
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
        this.dbh.loadPlayerInfo(username, playerName, (playername, raw) => {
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
                this.dbh.modifyGold(playername, offlineGold, 0, () => {});
            }

            // FIX: clamp the in-memory gold_0 value into [0, playerGoldMax]
            // here, mirroring loadUserData()'s equivalent data.gems clamp
            // above. redis.js's modifyGold() (just called above) already
            // self-corrects the persisted gold_0 field the same way once
            // its HINCRBY comes back out of range, but that correction is a
            // separate fire-and-forget write landing asynchronously --
            // without also clamping `data[4]`, this method could still hand
            // back an out-of-range value for the window before that
            // correction lands, and that value is what worldhandler.js
            // forwards straight onto the WU_SAVE_PLAYER_DATA wire as this
            // session's starting gold_0 (see the REFACTOR comment above).
            data.gold = Math.max(0, Math.min(data.gold, playerGoldMax));

            if (callback) {
                callback(playername, data);
            }
        });
    }

    // FIX: replaced a broken first attempt at this that referenced two
    // variables -- `index`, `colors` -- that didn't exist anywhere in this
    // function's scope, so calling it threw a ReferenceError immediately. It
    // also called the bare `DBH` global instead of the constructor-injected
    // `this.dbh` every other method in this class goes through (see the
    // class-level comment above -- the whole point of injecting `dbh` is that
    // this class never touches a raw client/global directly).
    //
    // `data` is the player object from WU_SAVE_PLAYER_DATA (format.js has
    // checked its shape), passed straight through to redis.js.
    savePlayerInfo(playerName, data, callback) {
        this.dbh.savePlayerInfo(playerName, data, callback);
    }

    // REFACTOR: thin passthroughs, so every database call elsewhere in the
    // userserver goes through this class -- context.js no longer exports
    // DatabaseHandler itself, only this class (DBLogic) -- instead of
    // reaching around it to the database handler directly --
    // matching the constructor-injection convention documented on the class
    // above (this class only ever talks to Redis through DatabaseHandler's
    // public methods), and keeping a single seam here if any of these ever
    // need real business logic later, the way savePlayerInfo()/
    // loadPlayerInfo() above already do.
    // Remember-me tokens (user/loginhandler.js handleLoginToken / handleMakeLoginToken):
    // logs out every device that remembered this account. Called when the
    // password is changed or reset, not when it's only re-hashed.
    revokeLoginTokens(username) {
        this.dbh.revokeLoginTokens(username);
    }

    savePassword(username, hash, salt) {
        this.dbh.savePassword(username, hash, salt);
    }

    clearUserFields(username, fields, callback) {
        this.dbh.clearUserFields(username, fields, callback);
    }

    loadRenameEmailQueue(callback) {
        this.dbh.loadRenameEmailQueue(callback);
    }

    removeFromRenameEmailQueue(username, callback) {
        this.dbh.removeFromRenameEmailQueue(username, callback);
    }

    loadUserEmailAndNotices(username, callback) {
        this.dbh.loadUserEmailAndNotices(username, callback);
    }

    setUserAdmin(username, flag, callback) {
        this.dbh.setUserAdmin(username, flag, callback);
    }

    saveAuctions(worldKey, data, callback) {
        this.dbh.saveAuctions(worldKey, data, callback);
    }

    saveLooks(worldKey, looks, callback) {
        this.dbh.saveLooks(worldKey, looks, callback);
    }

    saveBans(data, callback) {
        this.dbh.saveBans(data, callback);
    }

    savePlayerUserInfo(username, playerName, data, callback) {
        this.dbh.savePlayerUserInfo(username, playerName, data, callback);
    }

    saveQuests(playerName, data, callback) {
        this.dbh.saveQuests(playerName, data, callback);
    }

    saveAchievements(playerName, data, callback) {
        this.dbh.saveAchievements(playerName, data, callback);
    }

    saveItems(playerName, type, storeType, data, callback) {
        this.dbh.saveItems(playerName, type, storeType, data, callback);
    }

    saveUserBank(username, playerName, data, callback) {
        this.dbh.saveUserBank(username, playerName, data, callback);
    }

    loadUserBank(username, playerName, callback) {
        this.dbh.loadUserBank(username, playerName, callback);
    }

    loadAuctions(worldKey, callback) {
        this.dbh.loadAuctions(worldKey, callback);
    }

    loadLooks(worldKey, callback) {
        this.dbh.loadLooks(worldKey, callback);
    }

    loadGuilds(worldKey, callback) {
        this.dbh.loadGuilds(worldKey, callback);
    }

    saveGuilds(worldKey, json, callback) {
        this.dbh.saveGuilds(worldKey, json, callback);
    }

    loadBans(callback) {
        this.dbh.loadBans(callback);
    }

    loadLeaderboardData(callback) {
        this.dbh.loadLeaderboardData(callback);
    }

    addPlayerGoldOffline(playerName, goldAmount) {
        this.dbh.addPlayerGoldOffline(playerName, goldAmount);
    }

    loadQuests(playerName, callback) {
        this.dbh.loadQuests(playerName, callback);
    }

    loadAchievements(playerName, callback) {
        this.dbh.loadAchievements(playerName, callback);
    }

    loadItems(playerName, type, storeType, callback) {
        this.dbh.loadItems(playerName, type, storeType, callback);
    }

    // Resolves once the startup data migrations have finished (rejects if
    // one failed) -- main.js waits for it before accepting connections.
    get migrationReady() {
        return this.dbh.migrationReady;
    }

    // Remember-me tokens (user/loginhandler.js handleMakeLoginToken /
    // handleLoginToken).
    saveLoginToken(username, tokenHash, ttlSeconds, callback) {
        this.dbh.saveLoginToken(username, tokenHash, ttlSeconds, callback);
    }

    useLoginToken(username, tokenHash, ttlSeconds, callback) {
        this.dbh.useLoginToken(username, tokenHash, ttlSeconds, callback);
    }

    // Invites (invites.js).
    reserveInviteSlot(username, now, windowMs, limit, member, callback) {
        this.dbh.reserveInviteSlot(username, now, windowMs, limit, member, callback);
    }

    releaseInviteSlot(username, member) {
        this.dbh.releaseInviteSlot(username, member);
    }

    saveInvite(code, fields, ttlSeconds, callback) {
        this.dbh.saveInvite(code, fields, ttlSeconds, callback);
    }

    takeInvite(code, callback) {
        this.dbh.takeInvite(code, callback);
    }

    loadInviterInfo(username, callback) {
        this.dbh.loadInviterInfo(username, callback);
    }

    takeInviteReward(username, callback) {
        this.dbh.takeInviteReward(username, callback);
    }

    addInviteJoined(username) {
        this.dbh.addInviteJoined(username);
    }

    addUserGemsOffline(username, amount) {
        this.dbh.addUserGemsOffline(username, amount);
    }

    addUserNotice(username, text) {
        this.dbh.addUserNotice(username, text);
    }

    setUserFields(username, fields, callback) {
        this.dbh.setUserFields(username, fields, callback);
    }

    // Data maintenance from the userserver console (console/commands.js);
    // the migrations themselves are in database/redis/migrations/.
    resetLegacyLooksToDefault(callback) {
        this.dbh.resetLegacyLooksToDefault(callback);
    }

    wipeAllNewQuests(callback) {
        this.dbh.wipeAllNewQuests(callback);
    }

    wipeAllQuests(callback) {
        this.dbh.wipeAllQuests(callback);
    }

    migrateXpLevels(mode, isOnline, callback) {
        this.dbh.migrateXpLevels(mode, isOnline, callback);
    }

    undoXpLevels(isOnline, callback) {
        this.dbh.undoXpLevels(isOnline, callback);
    }

    clearXpLevelsBackup(callback) {
        this.dbh.clearXpLevelsBackup(callback);
    }

    getXpLevelsStartup(callback) {
        this.dbh.getXpLevelsStartup(callback);
    }

    setXpLevelsStartup(enabled, callback) {
        this.dbh.setXpLevelsStartup(enabled, callback);
    }

    storageFormatStatus(callback) {
        this.dbh.storageFormatStatus(callback);
    }

    migrateToReadableFormat(callback) {
        this.dbh.migrateToReadableFormat(callback);
    }

    migrateToLegacyFormat(callback) {
        this.dbh.migrateToLegacyFormat(callback);
    }
}

export default DatabaseLogic;
