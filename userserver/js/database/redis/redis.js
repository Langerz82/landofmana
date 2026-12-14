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


// FIX: dropped unused `crypto`/`fs`/`bcrypt` imports (verified: none of the
// three are referenced anywhere in this file). Leftover from before this
// file's account/player business logic -- including password hashing --
// moved out to database/databaselogic.js's DatabaseLogic class (see the REFACTOR
// comment below); this file's own job is now just plain Redis reads/writes.
import { RedisClient } from './redisclient.js';
import { PLAYER_GOLD_MAX } from '../limits.js';

// Data migrations (startup and console) live in migrations/ -- see
// migrations/index.js. Their methods are mixed onto DatabaseHandler.prototype
// (bottom of this file) and startMigrations() runs the startup ones.
import {
    initMigrations,
    initXpLevelMigration,
    initFormatMigration,
    migrationMethods,
    startMigrations,
    RENAME_EMAIL_QUEUE
} from './migrations/index.js';
// JSON storage format: the game data handed in and out of this file is
// plain objects/arrays (the same JSON the gameserver sends), stored with
// JSON.stringify(). Reads also accept data saved in the old comma-joined
// formats (storageformat.js), and migrations/readableformat.js converts existing data.
import {
    PLAYER_FIELD_CODECS,
    shortcutsCodec,
    completeQuestsCodec,
    nameListCodec,
    ipListCodec,
    itemsCodec,
    appearancesCodec,
    userLooksFromStored,
    userRecordFromStored,
    appearancesField,
    legacyLooksField,
    auctionCodec,
    auctionsKey,
    legacyAuctionsKey,
    pricesCodec,
    expsCodec,
    pStatsCodec
} from './storageformat.js';

// p:<name> field -> object, and back.
const readPlayerField = (field, raw) => PLAYER_FIELD_CODECS[field].read(raw);
const writePlayerField = (field, value) => PLAYER_FIELD_CODECS[field].write(value);

let client;

// The gold cap, for the gold migrations (handed to migrations/deps.js's
// initMigrations() in the constructor). The caps for live updates are
// applied by databaselogic.js; both come from ../limits.js.
const playerGoldMax = PLAYER_GOLD_MAX;

// hgetarray() and scanKeys() are methods of the client now
// (redisclient.js).

// TODO Array parseInt where appropriate.

// REFACTOR: this file used to also hold account/player *business logic*
// (createUser, removeUser, loadUser, createPlayer, createPlayerNameInUser,
// sendPlayers, transferOfflineGold, and the "gold" field sanitization
// decision) mixed in with plain Redis reads/writes. That logic now lives in
// database/databaselogic.js's DatabaseLogic class (context.js's `DBLogic`,
// the only thing the rest of the userserver calls), which calls back into
// the primitives below rather than touching `client` directly.
// DatabaseHandler here is meant to be just the data store/retrieval layer:
// given fixed parameters, do a Redis read or write and hand back the
// (mostly) raw result. Since then the remaining rules moved over too: the
// case-insensitive name check, the admin-flag and login-token checks, the
// gold/gems caps, which bans are active, expired or lifted, the leaderboard
// rows, and retrying a failed world-data load. What stays here is the
// storage itself -- key names, field layout and encoding (storageformat.js),
// the legacy per-character bank layout, and the data migrations.
//
// Read-then-write steps (adding to gold/gems, appending a notice, the
// invite rate limit) used to be Lua scripts here, so they ran atomically
// inside Redis. They are now plain reads and writes, which DatabaseLogic
// runs under per-key locks (../keylock.js) -- safe because one userserver is
// the only writer to its Redis.
//
// What stays here are operations that are a single Redis command anyway,
// and so atomic on their own: addPlayerGoldOffline()/addUserGemsOffline()'s
// HINCRBY, reserveUsername()'s SADD, reservePlayerNameLock()'s SET NX, and
// MULTI blocks such as takeInvite()'s read-and-delete.
//
// REFACTOR: this file used to also keep the bulk key-housekeeping/migration
// scripts (replaceSkills, removeOldValues, insertMissingPlayerKeys,
// createPlayerKeys, purgeStaleNewQuests, migrateGoldFields,
// migrateGold1ToUser, renameGold1ToBankGold, migrateBankToUser,
// migrateLooksToBase64) as methods here too, on the reasoning that -- like
// the atomic operations above --
// they only ever touch raw Redis keys, never `user`/`users`/`worldHandlers`
// or any other app-level object. They've since moved out to migrations/
// (mixed onto DatabaseHandler.prototype at the bottom of this file) since,
// unlike the atomic operations, none of them need to run as a single
// Redis-side operation -- they're just a different *kind* of data-layer
// work (bulk/one-off maintenance and migration, not per-request reads and
// writes) that was making this file harder to navigate mixed in with the
// rest.
// Userserver-wide bans (see loadBans()/saveBans() on DatabaseHandler).
const BANS_KEY = 'us:userbans';




// [{ username, banTime }, ...] -> [username, banTime, ...] for HSET,
// dropping malformed or already-expired records. Also takes the old
// "username,banTime" strings (migrations/bans.js migrateLegacyBans()).
const parseBanRecords = function (records) {
    const now = Date.now();
    const args = [];
    for (const rec of Array.isArray(records) ? records : []) {
        let username, banTime;
        if (rec && typeof rec === 'object') {
            username = rec.username;
            banTime = parseInt(rec.banTime, 10);
        } else if (typeof rec === 'string') {
            const idx = rec.lastIndexOf(',');
            if (idx <= 0) continue;
            username = rec.substring(0, idx);
            banTime = parseInt(rec.substring(idx + 1), 10);
        } else {
            continue;
        }
        if (typeof username !== 'string' || username === '') continue;
        if (!(banTime > now)) continue;
        args.push(username, String(banTime));
    }
    return args;
};


class DatabaseHandler {
    constructor(config) {
        // You may now connect a client to the Redis server bound to port 6379.
        // node-redis 6 behind the v3-shaped wrapper in redisclient.js.
        // Commands wait for the connection, so nothing below has to.
        client = new RedisClient(config);
        this.ready = true;

        // Hands the migrations (migrations/deps.js) the shared `client` and
        // playerGoldMax, so
        // replaceSkills()/removeOldValues()/purgeStaleNewQuests()/
        // insertMissingPlayerKeys()/createPlayerKeys()/migrateGoldFields()/
        // migrateGold1ToUser()/renameGold1ToBankGold()/migrateBankToUser()
        // below have what they need before any of them can run.
        initMigrations({
            client,
            playerGoldMax,
            bans: { BANS_KEY, parseBanRecords }
        });
        // The "xplevels" and "storageformat" console commands -- see
        // migrations/xplevels.js and migrations/readableformat.js.
        initXpLevelMigration({ client });
        initFormatMigration({ client });

        // Every startup migration, in dependency order (migrations/index.js).
        // A constructor can't be awaited, so they're handed back as one
        // promise: main.js awaits migrationReady before accepting
        // connections.
        this.migrationReady = startMigrations(this, config);
    }


    // Account ("usr") and character ("player") name sets. hasX(name,
    // callback(err, 1|0)) is an exact SISMEMBER; listX(callback(err, names))
    // reads the whole set. DatabaseLogic.ExistsUsername()/ExistsPlayerName()
    // combine them into the case-insensitive "is this name taken" check.
    hasUsername(name, callback) {
        client.sismember('usr', name, callback);
    }

    listUsernames(callback) {
        client.smembers('usr', callback);
    }

    hasPlayerName(name, callback) {
        client.sismember('player', name, callback);
    }

    listPlayerNames(callback) {
        client.smembers('player', callback);
    }

    // FIX: extracted straight out of createUser() (formerly in this file, now
    // DatabaseLogic.createUser() in database/databaselogic.js) so the atomic SADD -- the
    // actual fix for the username-registration race, see the FIX comment that
    // used to sit here -- stays a single Redis-side primitive. SADD is atomic
    // in Redis (returns 0 if the member was already present), which is what
    // makes it safe as a "reserve this name" operation under concurrent
    // requests; a non-atomic check-then-write in a separate logic layer would
    // reintroduce that race.
    reserveUsername(name, callback) {
        client.sadd('usr', name, (err, added) => {
            if (callback) {
                callback(name, !err && !!added, err);
            }
        });
    }

    unreserveUsername(name, callback) {
        client.srem('usr', name, (err) => {
            if (callback) {
                callback(name, !err, err);
            }
        });
    }

    // FIX: data[2] = bank_gold, written to the shared u:<username>
    // "bank_gold" field -- this is now the ONLY place in this file that
    // writes "bank_gold" on a normal player save; savePlayerInfo() (below)
    // used to also write it (from its own data[5]) but that's been removed
    // (see savePlayerInfo()'s REFACTOR comment) now that worldhandler.js's
    // (gameserver) loadPlayerDataUserInfo() sends the value here instead.
    //
    // REFACTOR: used to guard this write on `data[2] !== undefined`, back
    // when this method's only caller (userserver's worldhandler.js) could
    // still pass a 2-element [gems, looks_b64] array. That's no longer
    // possible: message[1][0] on the wire (this method's `data`, minus the
    // username/hash worldhandler.js shifts off first) is validated by
    // format.js as a strict 5-field tuple -- [username, hash, gems, looks,
    // bankGold] -- so any message that reaches this call already has
    // data[2]. Written unconditionally now; a future caller that somehow
    // omits it would hset "bank_gold" to the *string* "undefined" with no
    // guard to catch it, but nothing in this codebase does that today.
    //
    // REFACTOR: writes "looks_b64" now, not "looks2" -- shared/js/utils.js's
    // Utils.BinArrayToBase64() (whatever encoded `data[1]`, upstream) packs
    // 8 boolean flags per byte and base64-encodes the result now, instead of
    // the old comma-joined-32-bit-decimal-chunk format "looks2" held. Renamed
    // the field alongside the format change so an old-format value already
    // in Redis is never misread as new-format data (or vice versa) --
    // migrations/looks.js's migrateLooksToBase64() converts every pre-existing
    // "looks2" value to "looks_b64" once, at startup, before any player can
    // reach this method.
    savePlayerUserInfo(username, playerName, data, callback) {
        const uKey = 'u:' + username;

        client
            .multi()
            .sadd('usr', username)
            .hset(uKey, 'gems', data[0])
            .hset(uKey, appearancesField, appearancesCodec.encode(data[1]))
            .hdel(uKey, legacyLooksField)
            .hset(uKey, 'bank_gold', data[2])
            .exec((err) => {
                // The error (if any) is passed on -- this used to report success
                // even when the write failed.
                if (err) console.error('redis.savePlayerUserInfo ' + uKey + ': ' + err);
                if (callback) {
                    callback(username, playerName, data, err || null);
                }
            });
    }

    // FIX: seeds "bank_gold" at 0 here now, on every brand-new account --
    // see loadPlayerInfo()'s REFACTOR comments below for the full rationale
    // (savePlayerInfo() below no longer touches "bank_gold" at all -- see
    // its own REFACTOR comment). This is the one call site that makes "the
    // account's shared gold always lives on u:<username>" actually true
    // from a character's very first save, rather than merely true for
    // accounts that have survived one server restart's
    // migrateGold1ToUser()/renameGold1ToBankGold() pass. This is the only
    // call site for saveUserInfo() (new-account registration,
    // database/databaselogic.js's createUser()), so an unconditional hset here can't
    // ever clobber a real, already-existing account's balance.
    //
    // REFACTOR: seeds directly under "bank_gold" -- not "gold_1" -- since a
    // brand-new account has no legacy data to migrate through; it can go
    // straight to the field's current name. See renameGold1ToBankGold()'s
    // comment (migrations/) for the full rename rationale.
    saveUserInfo(username, data, callback) {
        const uKey = 'u:' + username;

        client
            .multi()
            .sadd('usr', username)
            .hset(uKey, 'username', username)
            .hset(uKey, 'hash', data[0])
            .hset(uKey, 'salt', data[1])
            .hset(uKey, 'banTime', data[2])
            .hset(uKey, 'banDuration', data[3])
            .hset(uKey, 'lastLoginTime', data[4])
            .hset(uKey, 'membership', data[5])
            // players / ipAddresses: arrays; bank: item list.
            .hset(uKey, 'players', nameListCodec.write(data[6] || []))
            .hset(uKey, 'gems', data[7])
            .hset(uKey, appearancesField, appearancesCodec.encode(data[8]))
            .hset(uKey, 'ipAddresses', ipListCodec.write(data[9] || []))
            .hset(uKey, 'bank_gold', data[10])
            .hset(uKey, 'bank', itemsCodec.write(data[11] || []))
            .hset(uKey, 'email', data[12] || '')
            // 1 for a guest account (PLAY AS GUEST), 0 otherwise -- see
            // DatabaseLogic.upgradeGuest(), which clears it.
            .hset(uKey, 'guest', data[13] ? 1 : 0)
            .exec((err) => {
                // The error (if any) is passed on -- this used to report success
                // even when the write failed.
                if (err) console.error('redis.saveUserInfo ' + uKey + ': ' + err);
                if (callback) {
                    callback(username, data, err || null);
                }
            });
    }

    // FIX: only ever saved `hash`, never `salt`. checkUser() (user/loginhandler.js) verifies
    // logins as sha1(password + db_user.salt), using whatever salt is already
    // on the account -- so a hash computed with a brand-new salt (as main.js's
    // changePassword admin command now does, matching createUser()'s pattern
    // of always minting a fresh salt for a fresh credential) would never
    // verify against the old salt still stored here. Save both together so
    // the two stay consistent.
    savePassword(username, hash, salt) {
        const uKey = 'u:' + username;
        // One HSET for both, so a failure can't leave a new hash with the
        // old salt.
        client.hset(uKey, 'hash', hash, 'salt', salt);
    }

    // callback(err, 1|0): whether the account record u:<username> exists.
    userExists(username, callback) {
        client.exists('u:' + username, callback);
    }

    // ADMIN: sets (flag truthy) or clears (flag falsy) the account-level
    // "admin" field read by loadPlayerUserInfo() above. callback(err).
    // DatabaseLogic.setUserAdmin() only calls it for an existing account.
    setUserAdminFlag(username, flag, callback) {
        const uKey = 'u:' + username;
        if (flag) client.hset(uKey, 'admin', '1', callback);
        else client.hdel(uKey, 'admin', callback);
    }

    deleteUserRecord(username, callback) {
        const uKey = 'u:' + username;

        client.del(uKey, (err) => {
            if (callback) {
                callback(username, !err, err);
            }
        });
    }

    deletePlayerRecord(playerName, callback) {
        const pKey = 'p:' + playerName;

        client.multi().del(pKey).srem('player', playerName).exec((err) => {
            if (callback) {
                callback(playerName, !err, err);
            }
        });
    }

    // FIX: also atomically clears "gemsoffline" (addUserGemsOffline(),
    // below) here, in the same multi/exec as the HGETALL -- same race
    // loadPlayerInfo()'s "goldoffline" handling above closes (see that
    // function's FIX comment): reading (HGETALL) and clearing (HDEL)
    // separately would let a concurrent addUserGemsOffline() HINCRBY landing
    // in the gap between the two get silently wiped out by the unconditional
    // clear, never folded in. The HGETALL still runs first inside the multi,
    // so "gemsoffline" (if any) is already present in `data` exactly as
    // HGETALL would have returned it on its own -- this only changes when
    // the field gets cleared, not what's handed back. What to *do* with
    // that raw amount -- adding it to "gems" and persisting the credit -- is
    // a data-manipulation decision, so it's left to
    // DatabaseLogic.loadUserData() (database/databaselogic.js) to make, matching this
    // file's "primitives only" convention (see the REFACTOR comment at the
    // top of this file).
    loadUserInfo(username, callback) {
        const uKey = 'u:' + username;

        client
            .multi()
            .hgetall(uKey)
            .hdel(uKey, 'gemsoffline')
            .hget(BANS_KEY, username)
            .exec((err, raw) => {
                // FIX: a Redis error or a missing record used to return without
                // calling back, leaving the login waiting forever. Now the callback
                // gets null and the caller answers the client.
                if (err || !Array.isArray(raw)) {
                    console.error('redis.loadUserInfo ' + username + ': ' + err);
                    if (callback) callback(username, null);
                    return;
                }

                // players/ipAddresses as arrays, bank as an item list,
                // "looks_b64" as base64 (see userRecordFromStored()).
                // (The whole record -- e-mail, IP addresses -- is no longer logged.)
                const data = userRecordFromStored(raw[0]);
                if (data === null || !(typeof data === 'object')) {
                    if (callback) callback(username, null);
                    return;
                }
                // End time (ms) of this account's entry in the userserver-wide ban
                // list (gameserver banuser/banplayer), null if none -- checked by
                // checkUser() (user/loginhandler.js) along with the account's own
                // banTime/banDuration.
                data.userBanTime = raw[2];

                if (callback) {
                    callback(username, data);
                }
            });
    }

    // callback(username, names) -- names is an array ([] if none).
    // On a Redis error names is null (not []): an empty list would look like
    // an account with no characters, and createPlayerNameInUser() would
    // then save a list holding only the new one.
    getUserPlayerNames(username, callback) {
        const uKey = 'u:' + username;

        client.hget(uKey, 'players', (err, reply) => {
            if (err) {
                console.error('redis.getUserPlayerNames ' + username + ': ' + err);
                if (callback) callback(username, null);
                return;
            }
            if (callback) {
                callback(username, nameListCodec.toArray(reply));
            }
        });
    }

    setUserPlayerNames(username, names, callback) {
        const uKey = 'u:' + username;

        client.hset(uKey, 'players', nameListCodec.write(names), (err) => {
            if (callback) {
                callback(username, !err, err);
            }
        });
    }

    getPlayerSummaryFields(playerName, callback) {
        const pKey = 'p:' + playerName;
        const keyArray = ['name', 'map', 'exps', 'colors', 'sprites'];

        client.hgetarray(pKey, keyArray, (err, reply) => {
            // [name, map, exps, colors, sprites] -- objects/arrays.
            if (Array.isArray(reply)) {
                reply = reply.map((v, i) => (i === 0 ? v : readPlayerField(keyArray[i], v)));
            }
            if (callback) {
                callback(playerName, err, reply);
            }
        });
    }

    // `addresses` is an array of IP address strings.
    setUserIpAddresses(username, addresses, callback) {
        const uKey = 'u:' + username;

        client.hset(uKey, 'ipAddresses', ipListCodec.write(addresses), (err) => {
            if (callback) {
                callback(username, !err, err);
            }
        });
    }

    // Settings window: the account's e-mail ('' clears it).
    setUserEmail(username, email, callback) {
        const uKey = 'u:' + username;

        client.hset(uKey, 'email', email, (err) => {
            if (callback) {
                callback(username, !err, err);
            }
        });
    }

    // Guest upgrade (DatabaseLogic.upgradeGuest): moves the whole u:<oldName>
    // record to u:<newName>. RENAMENX refuses if u:<newName> already exists, so
    // this can never overwrite another account. callback(ok, err).
    renameUserRecord(oldName, newName, callback) {
        client.renamenx('u:' + oldName, 'u:' + newName, (err, renamed) => {
            if (callback) {
                callback(!err && renamed === 1, err);
            }
        });
    }

    // Accounts renamed by the name cleanup that still need their e-mail
    // (migrations/names.js RENAME_EMAIL_QUEUE; sent by renamenotices.js).
    loadRenameEmailQueue(callback) {
        client.smembers(RENAME_EMAIL_QUEUE, (err, names) => {
            callback(err ? [] : names || []);
        });
    }

    removeFromRenameEmailQueue(username, callback) {
        client.srem(RENAME_EMAIL_QUEUE, username, () => {
            if (callback) callback();
        });
    }

    // callback(err, [email, notices]) -- both as stored (null if unset);
    // DatabaseLogic.loadUserEmailAndNotices() reads the notices list.
    readUserEmailAndNotices(username, callback) {
        client.hgetarray('u:' + username, ['email', 'notices'], callback);
    }

    // Deletes fields of u:<username> (e.g. "notices", "legacy_name").
    clearUserFields(username, fields, callback) {
        client.hdel('u:' + username, fields, (err) => {
            if (callback) callback(!err, err);
        });
    }

    // Sets several fields of u:<username> at once (fields: { name: value }).
    // callback(ok, err).
    setUserFields(username, fields, callback) {
        const uKey = 'u:' + username;
        const multi = client.multi();
        for (const [field, value] of Object.entries(fields)) {
            multi.hset(uKey, field, value);
        }

        multi.exec((err) => {
            if (callback) {
                callback(!err, err);
            }
        });
    }

    setUserLastLoginTime(username, value, callback) {
        const uKey = 'u:' + username;

        client.hset(uKey, 'lastLoginTime', value, (err) => {
            if (callback) {
                callback(username, !err, err);
            }
        });
    }

    // FIX: extracted straight out of createPlayer() (formerly in this file,
    // now DatabaseLogic.createPlayer() in database/databaselogic.js) so the atomic SET
    // NX EX -- the actual fix for the player-name-registration race, see the
    // FIX comment that used to sit here -- stays a single Redis-side
    // primitive. A short-lived, self-expiring reservation lock (NX = only if
    // not already set, EX = auto-expire) is what closes the multi-second
    // window between checking a name is free and that player's data actually
    // being saved; a non-atomic check-then-write in a separate logic layer
    // would reintroduce that race.
    reservePlayerNameLock(name, ttlSeconds, callback) {
        const nameLower = name.toLowerCase();

        client.set(
            'player_pending:' + nameLower,
            '1',
            'NX',
            'EX',
            ttlSeconds,
            (err, lockRes) => {
                if (callback) {
                    callback(name, !err && !!lockRes, err);
                }
            }
        );
    }

    // FIX: used to take the full `user` object (reading user.name/user.looks
    // directly) and apply a default-fill for a missing "looks_b64" value
    // inline. That default-fill is a business-logic decision
    // (database/databaselogic.js's DatabaseLogic.loadPlayerUserInfo() now
    // makes it, using the same user.looks fallback), not a data-retrieval
    // concern -- this just takes a plain username and hands back the raw
    // [gems, looks_b64] pair.
    //
    // REFACTOR: reads "looks_b64" here now, not "looks2" -- see
    // savePlayerUserInfo()'s REFACTOR comment above for the full rationale.
    // By the time any player can reach this call, main.js has already
    // awaited migrationReady (which now includes migrateLooksToBase64()),
    // so "looks_b64" is guaranteed to already hold whatever appearance data
    // this account has.
    loadPlayerUserInfo(username, callback) {
        const uKey = 'u:' + username;

        client
            .multi()
            .hget(uKey, 'gems')
            .hget(uKey, appearancesField)
            // ADMIN: account-level admin flag ("1" = admin, missing/"0" =
            // regular player). Set with the userserver console command
            // `setadmin <username> [1|0]`, or straight from redis-cli with
            // `HSET u:<username> admin 1`. Read on every player load and
            // forwarded to the gameserver as the 5th userInfo element.
            .hget(uKey, 'admin')
            .hget(uKey, legacyLooksField)
            .exec((err, raw) => {
                // Redis error -> null, so the login is abandoned instead of hanging.
                if (err || !Array.isArray(raw)) {
                    console.error('redis.loadPlayerUserInfo ' + username + ': ' + err);
                    if (callback) callback(username, null);
                    return;
                }

                // [gems, looks (base64, wire format), admin] -- "looks_b64"
                // is only read for an account not converted yet.
                const data = [raw[0], userLooksFromStored(raw[1], raw[3]), raw[2]];

                if (callback) {
                    callback(username, data);
                }
            });
    }

    // One character's saved record, as the JSON object the gameserver loads:
    // { name, map, stats, exps, gold, bankGold, skills, pStats, sprites,
    //   colors, shortcuts, completeQuests, goldOffline }.
    //
    // gold is p:<name> "gold_0"; bankGold is the account's shared gold
    // (u:<username> "bank_gold"), which is why `username` is needed too.
    // Both come back as the raw stored strings -- DatabaseLogic.loadPlayerInfo()
    // turns them into numbers.
    //
    // goldOffline is whatever addPlayerGoldOffline() staged; it is read and
    // cleared in the same MULTI, so a credit landing at the same moment is
    // never lost. DatabaseLogic.loadPlayerInfo() folds it into gold and
    // removes it before the record goes to the gameserver.
    loadPlayerInfo(username, playerName, callback) {
        const pKey = 'p:' + playerName;
        const uKey = 'u:' + username;

        client.hdel(pKey, 'skillSlots');

        client
            .multi()
            .hget(pKey, 'name')
            .hget(pKey, 'map')
            .hget(pKey, 'stats')
            .hget(pKey, 'exps')
            .hget(pKey, 'gold_0')
            .hget(uKey, 'bank_gold')
            .hget(pKey, 'goldoffline')
            .hdel(pKey, 'goldoffline')
            .hget(pKey, 'skills')
            .hget(pKey, 'pStats')
            .hget(pKey, 'sprites')
            .hget(pKey, 'colors')
            .hget(pKey, 'shortcuts')
            .hget(pKey, 'completeQuests')
            .exec((err, raw) => {
                // Redis error -> null, so the login is abandoned instead of hanging.
                if (err || !Array.isArray(raw)) {
                    console.error('redis.loadPlayerInfo ' + playerName + ': ' + err);
                    if (callback) callback(playerName, null);
                    return;
                }

                const [
                    name,
                    map,
                    stats,
                    exps,
                    gold0,
                    bank_gold,
                    goldOffline,
                    ,
                    /* hdel("goldoffline") reply, unused */ skills,
                    pStats,
                    sprites,
                    colors,
                    shortcuts,
                    completeQuests
                ] = raw;

                // The player record as the object the gameserver loads
                // (gameserver user/userhandler.js handleLoadPlayerInfo()).
                // gold/bankGold/goldOffline are the raw stored strings;
                // DatabaseLogic.loadPlayerInfo() turns them into numbers,
                // folds goldOffline into gold and removes it.
                const result = {
                    name,
                    map: readPlayerField('map', map),
                    stats: readPlayerField('stats', stats),
                    exps: readPlayerField('exps', exps),
                    gold: gold0,
                    bankGold: bank_gold,
                    skills: readPlayerField('skills', skills),
                    pStats: readPlayerField('pStats', pStats),
                    sprites: readPlayerField('sprites', sprites),
                    colors: readPlayerField('colors', colors),
                    shortcuts: shortcutsCodec.read(shortcuts),
                    completeQuests: completeQuestsCodec.read(completeQuests),
                    goldOffline
                };

                if (callback) {
                    callback(playerName, result);
                }
            });
    }

    // `info` is the player object from WU_SAVE_PLAYER_DATA:
    // { name, map, stats, exps, gold, skills, pStats, sprites, colors,
    //   shortcuts, completeQuests } (format.js checks its shape).
    savePlayerInfo(playerName, info, callback) {
        const pKey = 'p:' + playerName;

        client
            .multi()
            .sadd('player', info.name)
            .hset(pKey, 'name', info.name)
            .hset(pKey, 'map', writePlayerField('map', info.map))
            .hset(pKey, 'stats', writePlayerField('stats', info.stats))
            .hset(pKey, 'exps', writePlayerField('exps', info.exps))
            .hset(pKey, 'gold_0', info.gold)
            .hset(pKey, 'skills', writePlayerField('skills', info.skills))
            .hset(pKey, 'pStats', writePlayerField('pStats', info.pStats))
            .hset(pKey, 'sprites', writePlayerField('sprites', info.sprites))
            .hset(pKey, 'colors', writePlayerField('colors', info.colors))
            .hset(pKey, 'shortcuts', shortcutsCodec.write(info.shortcuts))
            .hset(pKey, 'completeQuests', completeQuestsCodec.write(info.completeQuests))
            .exec((err2, replies) => {
                if (err2) {
                    console.error('redis.savePlayerInfo ' + pKey + ': ' + err2);
                    console.warn(JSON.stringify(replies));
                }

                // FIX: the callback now always runs (the error, if any, is passed
                // as an extra argument) -- returning without it left the caller's
                // save bookkeeping waiting, and a logout or shutdown waited out its
                // timeout.
                if (callback) {
                    callback(playerName, err2 || null);
                }
            });
    }

    // FIX: was hget -> compute new value in JS -> hset, a classic
    // read-modify-write race. Two concurrent calls for the same player (e.g.
    // two auction settlements landing close together) could both read the
    // same starting value, and the second write clobbers the first's change --
    // a lost update that silently drops gold instead of adding it. HINCRBY is
    // atomic in Redis, so use it instead of a manual get-then-set round trip.
    //
    // FIX: used to check the field exists first via hexists (HINCRBY on a
    // missing field would just create it at goldAmount, which used to mask a
    // real "no record for this player" error condition, back when
    // "goldoffline" was expected to already exist on every real player). That
    // assumption no longer holds: loadPlayerInfo() (below) now hdels this
    // field entirely on every login (not resets it to 0) as part of reading
    // it -- so a real player can legitimately have no "goldoffline" field at
    // all between logging in and the next credit landing here. Requiring it
    // to pre-exist would silently drop exactly the credits this function
    // exists to stage. HINCRBY on a missing field self-heals by creating it
    // at goldAmount instead -- same tradeoff modifyGold() below already
    // accepts, and for the same reason: a genuinely bogus playerName here
    // would still fail well before this call (there's no path that reaches
    // WU_ADD_PLAYER_GOLD for a name nothing ever created).
    //
    // REFACTOR: this used to be a two-step design -- stage into "goldoffline"
    // here, then a separate getGoldOffline()/resetGoldOffline() (later
    // takeGoldOffline()/addGoldOffline()) pair read it back out and credited
    // gold_0 once the player's next save completed. That whole second half is
    // gone: "goldoffline" is now read back out and atomically cleared by
    // loadPlayerInfo() below (part of its normal per-login read), and folded
    // into gold_0 by DatabaseLogic.loadPlayerInfo() (database/databaselogic.js) --
    // see loadPlayerInfo()'s FIX comment (below) for why load time, not save
    // time, is what actually closes the "live session's autosave clobbers the
    // credit" race. This function's own job hasn't changed -- still just
    // atomically add goldAmount to "goldoffline" -- there's simply no
    // separate addGoldOffline()/transferOfflineGold() left to call afterward.
    //
    // NOTE: "goldoffline" is deliberately left unclamped here -- same
    // reasoning as "gemsoffline" on addUserGemsOffline() below: it's just a
    // signed staging delta (goldAmount can be negative, a deduction)
    // accumulating until the next login folds it into the real gold_0
    // balance, not a balance in its own right, so there's nothing wrong
    // with it sitting negative in between. This used to re-clamp the field
    // to a floor of 0 here, which database/databaselogic.js's loadPlayerInfo() FIX
    // comment specifically relied on to guarantee gold_0 could never go
    // negative -- that guarantee now comes from modifyGold()'s own
    // [0, playerGoldMax] clamp instead (see that function's FIX comment),
    // which covers the actual gold_0 balance regardless of whether the
    // delta folded into it was negative, so clamping this intermediate
    // delta too would be redundant.
    addPlayerGoldOffline(playerName, goldAmount) {
        console.info('redis.addPlayerGoldOffline: playerName:' + playerName);
        console.info('goldAmount:' + goldAmount);

        const pKey = 'p:' + playerName;

        client.hincrby(pKey, 'goldoffline', goldAmount, (err) => {
            if (err) {
                console.warn(
                    'redis.addPlayerGoldOffline: save error, ' +
                        JSON.stringify(err)
                );
                return;
            }
        });
    }

    // Lets admins credit gems to an account that isn't necessarily online
    // right now (WU_ADD_PLAYER_GOLD's gems equivalent) -- same staging
    // pattern as addPlayerGoldOffline() above: atomically add `amount` to
    // "gemsoffline" here, and loadUserInfo() above reads it back out and
    // atomically clears it as part of its own per-login HGETALL/HDEL multi.
    // DatabaseLogic.loadUserData() (database/databaselogic.js) is what actually folds
    // that raw amount into "gems" and persists the credit via modifyGems() --
    // see loadUserInfo()'s FIX comment above for the full race-safety
    // rationale (same one addPlayerGoldOffline()/loadPlayerInfo() already
    // rely on for gold).
    //
    // NOTE: unlike addPlayerGoldOffline()'s "goldoffline" above,
    // "gemsoffline" is deliberately left unclamped here -- it's just a
    // signed staging delta (an admin credit or, via a negative `amount`, a
    // debit) accumulating until the next login folds it into the real
    // "gems" balance, not a balance in its own right, so there's nothing
    // wrong with it sitting negative in between (it simply means net
    // debits are currently staged). Clamping the actual account balance
    // into [0, GEMS_MAX] happens once, at the point that balance is really
    // written -- modifyGems() below -- rather than being (redundantly, and
    // incorrectly) enforced on this intermediate delta too.
    addUserGemsOffline(userName, amount) {
        console.info('redis.addUserGemsOffline: userName:' + userName);
        console.info('amount:' + amount);

        const uKey = 'u:' + userName;

        client.hincrby(uKey, 'gemsoffline', amount, (err) => {
            if (err) {
                console.warn(
                    'redis.addUserGemsOffline: save error, ' +
                        JSON.stringify(err)
                );
                return;
            }
        });
    }

    // INVITES - BEGIN. Primitives for the invite-a-friend feature; the rules
    // (limits, reward, who gets credited) live in ../../invites.js.

    // Rate limit for sending invites: invlog:<username> is a sorted set of
    // send times (member = the invite code). readInviteLog drops the entries
    // at or before `olderThan` and gives the rest, oldest first:
    // callback(err, [[member, time], ...]). addToInviteLog records one send
    // and keeps the set for ttlMs. DatabaseLogic.reserveInviteSlot() does the
    // check-then-record under its per-account lock.
    readInviteLog(username, olderThan, callback) {
        const key = 'invlog:' + username;
        client
            .multi()
            .zremrangebyscore(key, '-inf', olderThan)
            .zrange(key, 0, -1, 'WITHSCORES')
            .exec((err, replies) => {
                if (err) return callback(err);
                const flat = replies[1] || [];
                const entries = [];
                for (let i = 0; i < flat.length; i += 2) entries.push([flat[i], Number(flat[i + 1])]);
                callback(null, entries);
            });
    }

    addToInviteLog(username, member, time, ttlMs, callback) {
        const key = 'invlog:' + username;
        client.multi().zadd(key, time, member).pexpire(key, ttlMs).exec((err) => callback(err));
    }

    // Gives back a slot taken by reserveInviteSlot (the invite couldn't be saved).
    // callback(err) is optional.
    releaseInviteSlot(username, member, callback) {
        client.zrem('invlog:' + username, member, callback || (() => {}));
    }

    // Saves an invite as inv:<code> { inviter, email, created }, expiring after
    // ttlSeconds. callback(ok).
    saveInvite(code, fields, ttlSeconds, callback) {
        const key = 'inv:' + code;
        const multi = client.multi();
        for (const [field, value] of Object.entries(fields)) {
            multi.hset(key, field, value);
        }
        multi.expire(key, ttlSeconds);

        multi.exec((err) => {
            callback(!err);
        });
    }

    // Reads and deletes inv:<code> in one MULTI, so an invite can only ever be
    // used once even if two new accounts try it at the same moment.
    // callback(fields | null) -- as stored; DatabaseLogic.takeInvite() checks
    // it is a real invite.
    takeInvite(code, callback) {
        const key = 'inv:' + code;

        client.multi().hgetall(key).del(key).exec((err, replies) => {
            if (err || !Array.isArray(replies)) {
                callback(null);
                return;
            }
            callback(replies[0]);
        });
    }

    // The inviter's account fields the invite reward needs. callback(fields |
    // null) -- null when the account no longer exists.
    loadInviterInfo(username, callback) {
        client.hgetarray(
            'u:' + username,
            ['username', 'ipAddresses', 'guest'],
            (err, reply) => {
                if (err || !Array.isArray(reply) || !reply[0]) {
                    callback(null);
                    return;
                }
                callback({
                    username: String(reply[0]),
                    ipAddresses: ipListCodec.toArray(reply[1]),
                    guest: String(reply[2]) === '1'
                });
            }
        );
    }

    // The u:<username> "notices" field (a JSON array of lines, shown once at
    // the next login -- user/loginhandler.js sendNotices): callback(err, raw
    // stored text or null). DatabaseLogic.addUserNotice() appends under its
    // per-account lock.
    readNotices(username, callback) {
        client.hget('u:' + username, 'notices', callback);
    }

    writeNotices(username, notices, callback) {
        client.hset('u:' + username, 'notices', JSON.stringify(notices), callback);
    }

    // Counts friends who joined from this account's invites (u:<name> "invites_joined").
    addInviteJoined(username) {
        client.hincrby('u:' + username, 'invites_joined', 1);
    }

    // Reads and clears "invitedBy" in one step, so the inviter is paid once
    // even if two saves race. callback(inviterName | null).
    takeInviteReward(username, callback) {
        const uKey = 'u:' + username;

        client
            .multi()
            .hget(uKey, 'invitedBy')
            .hdel(uKey, 'invitedBy')
            .exec((err, replies) => {
                if (err || !Array.isArray(replies)) {
                    console.warn('redis.takeInviteReward: ' + JSON.stringify(err));
                    callback(null);
                    return;
                }
                callback(replies[0] ? String(replies[0]) : null);
            });
    }

    // INVITES - END.

    // REMEMBER-ME TOKENS. ltok:<sha256 of token> -> username, expiring after
    // ttlSeconds; ltoks:<username> is the set of that account's token keys, so
    // they can all be revoked at once (password change/reset). Only the token's
    // hash is stored, so the database alone can't be used to log in.
    saveLoginToken(username, tokenHash, ttlSeconds, callback) {
        client
            .multi()
            .set('ltok:' + tokenHash, username, 'EX', ttlSeconds)
            .sadd('ltoks:' + username, tokenHash)
            .expire('ltoks:' + username, ttlSeconds)
            .exec((err) => {
                callback(!err);
            });
    }

    // callback(err, username or null): who a remember-me token belongs to.
    getLoginTokenOwner(tokenHash, callback) {
        client.get('ltok:' + tokenHash, callback);
    }

    // Renews a remember-me token (and the account's token list) for another
    // ttlSeconds. callback() when done.
    refreshLoginToken(username, tokenHash, ttlSeconds, callback) {
        client
            .multi()
            .expire('ltok:' + tokenHash, ttlSeconds)
            .expire('ltoks:' + username, ttlSeconds)
            .exec(() => {
                callback();
            });
    }

    // The account's remember-me tokens: callback(err, [tokenHash, ...]).
    listLoginTokens(username, callback) {
        client.smembers('ltoks:' + username, callback);
    }

    // Deletes these tokens and the account's token list. callback() when done.
    deleteLoginTokens(username, tokenHashes, callback) {
        const multi = client.multi();
        for (const h of tokenHashes) multi.del('ltok:' + h);
        multi.del('ltoks:' + username);
        multi.exec(() => callback());
    }


    // The player's gold of `type` (gold_0 carried, gold_1 bank):
    // callback(err, stored value or null). DatabaseLogic.modifyGold() reads,
    // adds and clamps, and writes back under its per-player lock.
    readPlayerGold(playerName, type, callback) {
        client.hget('p:' + playerName, 'gold_' + type, callback);
    }

    writePlayerGold(playerName, type, value, callback) {
        client.hset('p:' + playerName, 'gold_' + type, value, callback);
    }

    // The account's gems: callback(err, stored value or null).
    // DatabaseLogic.modifyGems() reads, adds and clamps, and writes back under
    // its per-account lock.
    readUserGems(username, callback) {
        client.hget('u:' + username, 'gems', callback);
    }

    writeUserGems(username, value, callback) {
        client.hset('u:' + username, 'gems', value, callback);
    }

    // ITEMS - BEGIN. New item store functions.

    // FIX: worldhandler.js's call sites (inventory/bank/equipment, back when
    // all three were per-character) briefly passed a 5th "maxNumber" argument
    // -- (playername, type, storeType, maxNumber, callback) -- while this
    // only declared 4 params, which silently bound maxNumber (e.g. 50) to
    // this method's `callback` parameter and dropped the real callback
    // function entirely, throwing "callback is not a function" on every
    // player login. worldhandler.js's call sites no longer pass maxNumber (it
    // was never used here anyway), so this stays at 4 params to match.
    //
    // REFACTOR: bank moved to the account level (see loadUserBank()/
    // saveUserBank() below and migrateBankToUser() in migrations/bank.js) -- this
    // is now only used for inventory and equipment, both still genuinely
    // per-character.
    //
    // FIX: used to silently `return` without invoking `callback` at all on
    // missing/empty data, on the assumption (see the old comment this
    // replaces, and the one on loadUserBank() below) that a character
    // calling this always already has "[]" (or real item JSON) saved for it.
    // That assumption isn't actually guaranteed: worldhandler.js's
    // createPlayerToWorld() only returns handleCreatePlayerItems()'s "[]" as
    // in-memory data for the brand-new character's initial
    // SendLoadPlayerData -- it never persists that to Redis. Any character
    // that hasn't been through a real save yet (server restart/crash, or
    // simply logging out right after creation, before an autosave lands) has
    // no `storeType` field in Redis at all, so the very next login silently
    // skipped calling back here and hung that login's checkLoadDataFull()
    // forever waiting for its count of 7 -- the same class of bug already
    // fixed for loadQuests()/loadUserBank() elsewhere in this file. Now
    // defaults to an empty item list and always calls back instead.
    loadItems(playerName, type, storeType, callback) {
        const pKey = 'p:' + playerName;

        client.hget(pKey, storeType, (err, data) => {
            // FIX: a Redis error used to load as an empty list -- and the next
            // save then wrote that empty list over the real items. Now the
            // callback gets null and the login is abandoned.
            if (err) {
                console.error('redis.loadItems ' + pKey + ' ' + storeType + ': ' + err);
                if (callback) callback(playerName, null);
                return;
            }
            if (!data || data === '') {
                data = '[]';
            }
            if (callback) {
                callback(playerName, readPlayerField(storeType, data));
            }
        });
    }

    saveItems(playerName, type, storeType, data, callback) {
        const pKey = 'p:' + playerName;
        console.info('saveItems: ' + data);
        console.info('pKey: ' + pKey);
        console.info('storeType: ' + storeType);

        client.hset(pKey, storeType, writePlayerField(storeType, data), (err) => {
            // FIX: the callback now always runs (the error, if any, is passed
            // as an extra argument) -- returning without it left the caller's
            // save bookkeeping waiting, and a logout or shutdown waited out its
            // timeout.
            if (err) console.error('redis.saveItems ' + pKey + ' ' + storeType + ': ' + err);
            if (callback) {
                callback(playerName, err || null);
            }
        });
    }

    // BANK -- an account's shared bank is the u:<username> "bank" field; an
    // account migrateBankToUser() (migrations/bank.js) couldn't merge keeps
    // each character's own p:<playerName> "bank" field instead.
    // DatabaseLogic.loadUserBank()/saveUserBank() decide which one to use.
    //
    // callback(err, items or null) -- null when the account has no shared
    // bank (not migrated, or a brand-new account).
    readAccountBank(username, callback) {
        client.hget('u:' + username, 'bank', (err, data) => {
            if (err) return callback(err);
            callback(null, data != null ? itemsCodec.read(data) : null);
        });
    }

    // callback(err, items) -- [] when the character has no bank field.
    readCharacterBank(playerName, callback) {
        client.hget('p:' + playerName, 'bank', (err, data) => {
            if (err) return callback(err);
            callback(null, itemsCodec.read(data));
        });
    }

    writeAccountBank(username, items, callback) {
        client.hset('u:' + username, 'bank', itemsCodec.write(items), callback);
    }

    writeCharacterBank(playerName, items, callback) {
        client.hset('p:' + playerName, 'bank', itemsCodec.write(items), callback);
    }


    // ITEMS - END. End of Item Functions.

    // QUESTS - BEGIN. - TODO - Check quests variables (repeat needs to be removed.)
    // TODO - Just do new save rather than appending to key "quests".

    // example {id: id, type: 2, npcId: this.id, objectId: topEntity.kind, count: mobCount, repeat: repeat}
    saveQuests(playerName, data, callback) {
        const pKey = 'p:' + playerName;

        client.hset(pKey, 'newquests', writePlayerField('newquests', data), (err) => {
            // FIX: the callback now always runs (the error, if any, is passed
            // as an extra argument) -- returning without it left the caller's
            // save bookkeeping waiting, and a logout or shutdown waited out its
            // timeout.
            if (err) console.error('redis.saveQuests ' + pKey + ': ' + err);
            if (callback) {
                callback(playerName, err || null);
            }
        });
    }

    loadQuests(playerName, callback) {
        console.info('loadQuest');
        const pKey = 'p:' + playerName;

        client.hget(pKey, 'newquests', (err, data) => {
            // Redis error -> null (the login is abandoned), not an empty list
            // the next save would write over the real quests.
            if (err) {
                console.error('redis.loadQuests ' + pKey + ': ' + err);
                if (callback) callback(playerName, null);
                return;
            }
            if (!data || data === '') {
                // FIX: was `data = []` -- a real array, not a JSON string.
                // This value goes straight over the wire to the gameserver's
                // handleLoadPlayerQuests() (userhandler.js), which does
                // `JSON.parse(msg)`. JSON.parse coerces a non-string argument
                // via ToString first, so JSON.parse([]) becomes
                // JSON.parse("") -- "Unexpected end of JSON input" on every
                // login for any player with no "newquests" field (e.g. every
                // player after purgeStaleNewQuests() wipes it). saveQuests()
                // always stores a JSON string, and the brand-new-player path
                // (handleCreatePlayerQuests() in worldhandler.js) already
                // returns the string '[]' -- match that shape here too.
                data = '[]';
            }
            console.info(pKey);
            console.info('getItems - data=' + data);
            if (callback) {
                callback(playerName, readPlayerField('newquests', data));
            }
        });
    }
    // QUESTS - END.

    // ACHIEVEMENTS - START.
    saveAchievements(playerName, data, callback) {
        console.info('saveAchievement');
        const pKey = 'p:' + playerName;

        client.hset(
            pKey,
            'achievements',
            writePlayerField('achievements', data),
            (err) => {
                // FIX: the callback now always runs (the error, if any, is passed
                // as an extra argument) -- returning without it left the caller's
                // save bookkeeping waiting, and a logout or shutdown waited out its
                // timeout.
                if (err) console.error('redis.saveAchievements ' + pKey + ': ' + err);
                if (callback) {
                    callback(playerName, err || null);
                }
            }
        );
    }

    // FIX: used to silently `return` without invoking `callback` at all on
    // missing/empty data -- but handleCreatePlayerAchievements() (worldhandler.js)
    // only returns '[]' as in-memory data for a brand-new character's initial
    // SendLoadPlayerData, it never persists that to Redis. Any character that
    // hasn't been through a real save yet has no 'achievements' field at all,
    // so the very next login silently skipped calling back here and hung that
    // login's checkLoadDataFull() forever waiting for its count of 7 -- the
    // same class of bug already fixed for loadQuests()/loadUserBank()/
    // loadItems() elsewhere in this file. Now defaults to an empty
    // achievements list and always calls back instead.
    loadAchievements(playerName, callback) {
        console.info('loadAchievement');
        const pKey = 'p:' + playerName;

        client.hget(pKey, 'achievements', (err, data) => {
            // Redis error -> null (the login is abandoned), not an empty list
            // the next save would write over the real achievements.
            if (err) {
                console.error('redis.loadAchievements ' + pKey + ': ' + err);
                if (callback) callback(playerName, null);
                return;
            }
            data = readPlayerField('achievements', data);
            if (callback) {
                callback(playerName, data);
            }
        });
    }
    // ACHIEVEMENTS - END.

    // AUCTION DATABASE CALLS.
    // gs:auctions-<world> holds the world's whole auction list as one JSON
    // array (see storageformat.js). It replaces the old gs:auction-<world>
    // set of comma-joined records, which is still read if the new key isn't
    // there yet. callback(err, auctions) -- an array of
    // { seller, price, item: { kind, count, durability, durabilityMax,
    // experience } }. (DatabaseLogic.loadAuctions() retries on an error.)
    readAuctions(worldKey, callback) {
        client.get(auctionsKey(worldKey), (err, raw) => {
            if (err) return callback(err);
            if (typeof raw === 'string') return callback(null, auctionCodec.read(raw));
            client.smembers(legacyAuctionsKey(worldKey), (err2, reply) => {
                if (err2) return callback(err2);
                callback(null, reply.map((rec) => auctionCodec.fromCsv(rec)));
            });
        });
    }

    saveAuctions(worldKey, data, callback) {
        console.info('redis - saveAuctions: ' + JSON.stringify(data));

        client
            .multi()
            .set(auctionsKey(worldKey), auctionCodec.write(data))
            .del(legacyAuctionsKey(worldKey))
            .exec((err, reply) => {
                // The callback always runs (the world's "auctions saved" flag
                // waits on it).
                if (err) {
                    console.error(
                        'redis - saveAuctions: ' + JSON.stringify(err)
                    );
                }
                if (callback) {
                    callback(worldKey, reply, err || null);
                }
            });
    }
    // END AUCTION DB CALLS.

    // START LOOKS DB CALLS.
    // gs:looks-<world> "prices": JSON array of prices by appearance index
    // (was comma-joined). callback(err, prices) -- an array of numbers, or
    // null when none are saved yet. (DatabaseLogic.loadLooks() retries on an
    // error.)
    readLooks(worldKey, callback) {
        client.hget('gs:looks-' + worldKey, 'prices', (err, reply) => {
            if (err) return callback(err);
            callback(null, reply ? pricesCodec.read(reply) : null);
        });
    }

    saveLooks(worldKey, looks, callback) {
        console.info('redis - saveLooks: ' /*+JSON.stringify(looks)*/);
        const key = 'gs:looks-' + worldKey;

        // FIX: the DEL and HSET were two separate commands, so a failure
        // between them left the prices deleted; one MULTI now. The callback
        // also always runs now (the world's "looks saved" flag waits on it).
        client.multi().del(key).hset(key, 'prices', pricesCodec.write(looks)).exec((err, replies) => {
            if (err) console.error('redis - saveLooks:' + JSON.stringify(err));
            if (callback) {
                callback(worldKey, err ? null : replies[1], err || null);
            }
        });
    }
    // END LOOKS DB CALLS.

    // GUILD DB CALLS.
    // Every guild on a world, stored as the one JSON string the gameserver
    // builds (gameserver/js/world/guildmanager.js), under gs:guilds-<world>
    // next to that world's auctions and looks. callback(err, json) -- json
    // is '' when the world has no saved guilds yet. (DatabaseLogic.
    // loadGuilds() retries on an error.)
    readGuilds(worldKey, callback) {
        client.get('gs:guilds-' + worldKey, (err, reply) => {
            if (err) return callback(err);
            callback(null, typeof reply === 'string' ? reply : '');
        });
    }

    saveGuilds(worldKey, json, callback) {
        const key = 'gs:guilds-' + worldKey;

        client.set(key, json, (err, reply) => {
            if (err) console.error('redis - saveGuilds: ' + JSON.stringify(err));
            if (callback) callback(worldKey, reply, err || null);
        });
    }
    // END GUILD DB CALLS.

    // LEADERBOARD
    // Every player's stored ranking stats: callback(err, entries) with
    // entries = [[name, exps list, pStats list], ...] for every name in the
    // "player" set that has a record. The reads go out in batches so one huge
    // MULTI doesn't hold Redis for the whole player base at once.
    // DatabaseLogic.loadLeaderboardData() turns them into ranking rows.
    readPlayerRankStats(callback) {
        const BATCH = 500;

        client.smembers('player', (err, names) => {
            if (err || !Array.isArray(names)) return callback(err || new Error('no player set'));
            const entries = [];
            const next = (start) => {
                if (start >= names.length) return callback(null, entries);
                const batch = names.slice(start, start + BATCH);
                const m = client.multi();
                for (const name of batch) {
                    m.hget('p:' + name, 'exps');
                    m.hget('p:' + name, 'pStats');
                }

                m.exec((err2, replies) => {
                    if (err2 || !Array.isArray(replies)) return callback(err2 || new Error('no replies'));
                    for (let i = 0; i < batch.length; ++i) {
                        const exps = replies[i * 2];
                        if (exps === null || typeof exps === 'undefined') continue; // no record
                        entries.push([
                            batch[i],
                            expsCodec.toArray(exps) || [],
                            pStatsCodec.toArray(replies[i * 2 + 1]) || []
                        ]);
                    }
                    next(start + BATCH);
                });
            };
            next(0);
        });
    }
    // END LEADERBOARD.

    // BANNED USERS
    // CHANGE: bans are now userserver-wide instead of per gameserver. They
    // used to live in one set per world (b:bans-<worldKey>) that each
    // gameserver del'd and rewrote wholesale on save, so a ban issued on one
    // gameserver never applied on any other. All bans now live in ONE HASH,
    // us:userbans -- field = username, value = ban end time (ms) -- shared by
    // every gameserver attached to this userserver. (Not the old 'b:bans'
    // name: migrations/cleanup.js's removeOldValues() still deletes that key on
    // startup.) Bans are HSET one by one, so a gameserver's save never wipes
    // bans issued on another gameserver.
    //
    // callback(err, { username: banTime string, ... } or null) -- every
    // stored ban, expired ones included (after folding in the old per-world
    // sets once, migrations/bans.js).
    readBans(callback) {
        this.migrateLegacyBans(() => {
            client.hgetall(BANS_KEY, callback);
        });
    }

    // Removes these usernames' bans.
    deleteBans(usernames) {
        client.hdel(BANS_KEY, usernames);
    }

    // Stores bans and lifts others in one MULTI: `active` is
    // [[username, banTime], ...], `lifted` a list of usernames.
    // callback(err, number of new bans).
    writeBans(active, lifted, callback) {
        const m = client.multi();
        if (active.length > 0) m.hset(BANS_KEY, ...active.map(([u, t]) => [u, String(t)]));
        if (lifted.length > 0) m.hdel(BANS_KEY, lifted);

        m.exec((err, replies) => {
            if (err) console.error('redis - writeBans: ' + JSON.stringify(err));
            callback(err || null, !err && active.length > 0 ? replies[0] : 0);
        });
    }
    // END BANNED USERS
}

// Mixes replaceSkills/removeOldValues/purgeStaleNewQuests/
// insertMissingPlayerKeys/createPlayerKeys/migrateGoldFields/
// migrateGold1ToUser/renameGold1ToBankGold/migrateBankToUser/
// migrateLooksToBase64/resetLegacyLooksToDefault/wipeAllNewQuests
// (migrations/) onto DatabaseHandler.prototype, so every `this.<name>(...)`
// call above --
// in the constructor, and between these functions themselves -- keeps
// resolving exactly as it did back when they were defined as methods
// directly on this class.
Object.assign(DatabaseHandler.prototype, migrationMethods);

export default DatabaseHandler;
