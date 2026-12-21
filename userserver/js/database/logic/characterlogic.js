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

// Character rules for DatabaseLogic: an account's character list, creating a
// character, and its gold and bank. Mixed into DatabaseLogic.prototype by
// ../databaselogic.js.

import { Types } from '../../core/common.js';
import { PLAYER_GOLD_MAX } from '../limits.js';
import { SPRITE_FIELDS } from '../storageformat.js';
import { lockUser, lockPlayer } from './locks.js';
import { storedInt, clamp, nameTaken } from './values.js';

export default class CharacterLogic {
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
            // logs the account out (app/connections.js conn.onClose) -- and the player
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
    // through world/playerloading.js's createPlayerToWorld() -> gameserver load ->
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

    ExistsPlayerName(name, callback) {
        nameTaken(
            (n, cb) => this.hasPlayerName(n, cb),
            (cb) => this.listPlayerNames(cb),
            name,
            callback
        );
    }

    // FIX: this used to run a repair pass (sanitizeGoldField()) here,
    // clamping a negative gold_0/gold_1 back to 0 and persisting the repair
    // via setPlayerGold(). Removed -- there's no remaining path that can ever
    // put a negative value into gold_0/gold_1 in the first place:
    //   - The only full-write path, savePlayerInfo() below, is gated by
    //     userserver/js/net/format.js's WU_SAVE_PLAYER_DATA check (msg[4] is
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
}
