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

// The Redis backend: a generic record store, with no game knowledge.
// database/databaselogic.js (DatabaseLogic) is the only user; it decides
// which collections and fields hold what, how values are encoded
// (../storageformat.js), and the game rules. A different database would
// replace this file with one offering the same calls.
//
// Data is organised in collections, each entry named by an id:
//   records       named fields (a Redis hash)         user, player, invite,
//                                                     worldLooks, bans
//   values        one stored text, may expire         worldAuctions,
//                                                     worldGuilds, loginToken,
//                                                     playerNameLock, crazyGamesUser
//   sets          unordered unique members            usernames, playerNames,
//                                                     userLoginTokens,
//                                                     renameEmailQueue,
//                                                     worldAuctionsLegacy
//   sorted sets   members with a numeric score        inviteLog
//   (drop-off counters, ../../services/funnel.js: records funnelDay, funnelAccount;
//   set funnelVisitors. Gem shop, ../../services/gemshop.js: records gemOrder, set
//   openGemOrders and paidGemOrders)
// Collections with a single entry (usernames, bans...) ignore the id.
//
// Every call returns a promise of its result, rejected on a database error.
// Its commands are sent before it returns, so calls reach Redis in the order
// they are made. A call made of one Redis command runs on its own; one made
// of several runs them in one MULTI, so together or not at all, and batch()
// runs several calls in one MULTI.
// (Inside a MULTI a command with an invalid argument -- undefined, null or
// an object -- is skipped on its own and the rest still run, as with
// node-redis 3; on its own it is refused. See redisclient.js.)
//
// The data migrations (migrations/, run at startup) are Redis-specific, use
// the client directly, and take callbacks (see logic/maintenancelogic.js).
//
// ONE USERSERVER PER REDIS: DatabaseLogic keeps its locks in memory (see
// ../keylock.js), so no other process may write to this database.

import { RedisClient, to } from './redisclient.js';
import RedisSaveLog from './redissavelog.js';
import { PLAYER_GOLD_MAX } from '../limits.js';
import { auctionsKey, legacyAuctionsKey } from '../storageformat.js';

import {
    initMigrations,
    initXpLevelMigration,
    initFormatMigration,
    initAchievementTotalsMigration,
    initLegacyItemsMigration,
    initEnergyStatMigration,
    migrationMethods,
    startMigrations,
    RENAME_EMAIL_QUEUE
} from './migrations/index.js';

let client;

// The gold cap, for the gold migrations (handed to migrations/deps.js's
// initMigrations() in the constructor).
const playerGoldMax = PLAYER_GOLD_MAX;

// Userserver-wide bans: one hash, field = username, value = ban end (ms).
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

// Where each collection's entries live in Redis.
const KEYS = {
    user: (id) => 'u:' + id,
    player: (id) => 'p:' + id,
    invite: (id) => 'inv:' + id,
    worldLooks: (id) => 'gs:looks-' + id,
    bans: () => BANS_KEY,
    worldAuctions: (id) => auctionsKey(id),
    worldAuctionsLegacy: (id) => legacyAuctionsKey(id),
    worldGuilds: (id) => 'gs:guilds-' + id,
    loginToken: (id) => 'ltok:' + id,
    userLoginTokens: (id) => 'ltoks:' + id,
    playerNameLock: (id) => 'player_pending:' + id,
    usernames: () => 'usr',
    playerNames: () => 'player',
    renameEmailQueue: () => RENAME_EMAIL_QUEUE,
    inviteLog: (id) => 'invlog:' + id,
    crazyGamesUser: (id) => 'cg:' + id,
    // Drop-off counters (../../services/funnel.js): one record of step counts per day,
    // one record per new account (its day and the steps it has reached), and
    // one set per day of hashed visitor addresses.
    funnelDay: (id) => 'fun:d:' + id,
    funnelAccount: (id) => 'fun:a:' + id,
    funnelVisitors: (id) => 'fun:v:' + id,
    gemOrder: (id) => 'gemorder:' + id,
    openGemOrders: () => 'gemorders:open',
    paidGemOrders: () => 'gemorders:paid'
};

const keyOf = (collection, id) => {
    const k = KEYS[collection];
    if (!k) throw new Error('database: unknown collection ' + collection);
    return k(id);
};

const list = (v) => (Array.isArray(v) ? v : [v]);

// Each call: the Redis commands it needs, and how their replies become its
// result.
const OPS = {
    // --- records
    // { field: value, ... }, or null when there is none
    getRecord: (c, id) => ({ commands: [['hgetall', keyOf(c, id)]], result: (r) => r[0] }),
    // [value or null, ...] in the order of `fields`
    getFields: (c, id, fields) => ({
        commands: fields.map((f) => ['hget', keyOf(c, id), f]),
        result: (r) => r
    }),
    getField: (c, id, field) => ({ commands: [['hget', keyOf(c, id), field]], result: (r) => r[0] }),
    // values: { field: value, ... }; one HSET per field. The
    // number of fields that are new.
    setFields: (c, id, values) => ({
        commands: Object.entries(values).map(([f, v]) => ['hset', keyOf(c, id), f, v]),
        result: (r) => r.reduce((n, x) => n + (typeof x === 'number' ? x : 0), 0)
    }),
    deleteFields: (c, id, fields) => ({
        commands: [['hdel', keyOf(c, id), list(fields)]],
        result: () => undefined
    }),
    // adds `by` (a whole number, may be negative): the new value.
    // One atomic step.
    incrementField: (c, id, field, by) => ({
        commands: [['hincrby', keyOf(c, id), field, by]],
        result: (r) => r[0]
    }),
    // sets a field only if the record doesn't have it yet: true when
    // it was set. One atomic step.
    setFieldIfNew: (c, id, field, value) => ({
        commands: [['hsetnx', keyOf(c, id), field, value]],
        result: (r) => r[0] === 1
    }),
    // reads a field and deletes it, together: value or null
    takeField: (c, id, field) => ({
        commands: [['hget', keyOf(c, id), field], ['hdel', keyOf(c, id), field]],
        result: (r) => r[0]
    }),
    // reads a whole record and deletes it, together
    takeRecord: (c, id) => ({
        commands: [['hgetall', keyOf(c, id)], ['del', keyOf(c, id)]],
        result: (r) => r[0]
    }),

    // --- any entry
    exists: (c, id) => ({ commands: [['exists', keyOf(c, id)]], result: (r) => r[0] > 0 }),
    remove: (c, id) => ({ commands: [['del', keyOf(c, id)]], result: () => undefined }),
    // renames an entry unless the new id is taken: whether it was
    rename: (c, oldId, newId) => ({
        commands: [['renamenx', keyOf(c, oldId), keyOf(c, newId)]],
        result: (r) => r[0] === 1
    }),
    // the entry is deleted after ttlMs
    expire: (c, id, ttlMs) => ({ commands: [['pexpire', keyOf(c, id), ttlMs]], result: () => undefined }),
    // it isn't after all: undoes expire
    keep: (c, id) => ({ commands: [['persist', keyOf(c, id)]], result: () => undefined }),

    // --- values
    getValue: (c, id) => ({ commands: [['get', keyOf(c, id)]], result: (r) => r[0] }),
    // options: { ttlMs, onlyIfNew }. Whether it was stored -- false when
    // onlyIfNew and the entry already exists
    setValue: (c, id, value, options = {}) => ({
        commands: [[
            'set',
            keyOf(c, id),
            value,
            ...(options.onlyIfNew ? ['NX'] : []),
            ...(options.ttlMs ? ['PX', options.ttlMs] : [])
        ]],
        result: (r) => r[0] !== null && r[0] !== undefined
    }),

    // --- sets: setAdd/setRemove give the number added/removed
    setAdd: (c, id, members) => ({ commands: [['sadd', keyOf(c, id), list(members)]], result: (r) => r[0] }),
    setRemove: (c, id, members) => ({ commands: [['srem', keyOf(c, id), list(members)]], result: (r) => r[0] }),
    setHas: (c, id, member) => ({ commands: [['sismember', keyOf(c, id), member]], result: (r) => r[0] > 0 }),
    // [member, ...]
    setMembers: (c, id) => ({ commands: [['smembers', keyOf(c, id)]], result: (r) => r[0] }),

    // --- sorted sets
    sortedAdd: (c, id, score, member) => ({ commands: [['zadd', keyOf(c, id), score, member]], result: (r) => r[0] }),
    sortedRemove: (c, id, member) => ({ commands: [['zrem', keyOf(c, id), member]], result: (r) => r[0] }),
    // removes every member scored at or below maxScore
    sortedRemoveUpTo: (c, id, maxScore) => ({
        commands: [['zremrangebyscore', keyOf(c, id), '-inf', maxScore]],
        result: (r) => r[0]
    }),
    // [[member, score], ...] lowest score first
    sortedRange: (c, id) => ({
        commands: [['zrange', keyOf(c, id), 0, -1, 'WITHSCORES']],
        result: (r) => {
            const flat = r[0] || [];
            const out = [];
            for (let i = 0; i < flat.length; i += 2) out.push([flat[i], Number(flat[i + 1])]);
            return out;
        }
    })
};

// Calls only for the log of failed saves: what the data layer does by reading first, as one
// command that can be run at any time.
const SCRIPT_OPS = {
    // sets the field in the first record if that has it, else in the second
    setFieldWhereItIs: ([c1, id1], [c2, id2], field, value) => ({
        commands: [[
            'eval',
            'local k=KEYS[2] if redis.call("HEXISTS",KEYS[1],ARGV[1])==1 then k=KEYS[1] end ' +
                'return redis.call("HSET",k,ARGV[1],ARGV[2])',
            2, keyOf(c1, id1), keyOf(c2, id2), field, value
        ]]
    }),
    // adds a name to a record's JSON list, unless it is there or there is no record
    addToListField: (c, id, field, name) => ({
        commands: [[
            'eval',
            'if redis.call("EXISTS",KEYS[1])==0 then return 0 end ' +
                'local l=cjson.decode(redis.call("HGET",KEYS[1],ARGV[1]) or "[]") ' +
                'for _,v in ipairs(l) do if v==ARGV[2] then return 0 end end ' +
                'l[#l+1]=ARGV[2] return redis.call("HSET",KEYS[1],ARGV[1],cjson.encode(l))',
            1, keyOf(c, id), field, name
        ]]
    })
};

// The Redis commands of the calls batch() takes: [[name, ...args], ...].
const commandsOf = (calls) =>
    calls.flatMap(([name, ...args]) => (OPS[name] || SCRIPT_OPS[name])(...args).commands);

// The reply to commands already sent; throws on an error (to() keeps the
// client from logging it as well).
async function replyTo(promise) {
    const [err, reply] = await to(promise);
    if (err) throw err;
    return reply;
}

function sendTogether(commands) {
    const m = client.multi();
    for (const [name, ...args] of commands) m[name](...args);
    return replyTo(m.exec());
}

// Sends one call's commands (one on its own, several in a MULTI) and gives
// its result.
async function run(op) {
    if (op.commands.length === 0) return op.result([]);
    if (op.commands.length === 1) {
        const [name, ...args] = op.commands[0];
        return op.result([await replyTo(client[name](...args))]);
    }
    return op.result(await sendTogether(op.commands));
}

class DatabaseHandler {
    constructor(config) {
        client = new RedisClient(config);
        this.ready = true;

        initMigrations({
            client,
            playerGoldMax,
            bans: { BANS_KEY, parseBanRecords }
        });
        initXpLevelMigration({ client });
        initFormatMigration({ client });
        initAchievementTotalsMigration({ client });
        initLegacyItemsMigration({ client });
        initEnergyStatMigration({ client });

        // Resolves once the startup data migrations have finished.
        this.migrationReady = startMigrations(this, config);
    }

    // batch([[call, ...args], ...]) -> [result, ...]: several calls in one
    // MULTI -- they all happen, in order, with nothing else in between.
    // A call that can't be built (unknown name or collection) fails the whole
    // batch: nothing is sent.
    async batch(calls) {
        const ops = calls.map(([name, ...args]) => {
            if (!OPS[name]) throw new Error('database: unknown call ' + name);
            return OPS[name](...args);
        });
        const commands = ops.flatMap((op) => op.commands);
        const replies = commands.length > 0 ? await sendTogether(commands) : [];
        let next = 0;
        return ops.map((op) => op.result(replies.slice(next, (next += op.commands.length))));
    }

    // The log of failed saves in this database's own commands (../failedsaves.js).
    static saveLog(file, config) {
        return new RedisSaveLog(file, config, commandsOf);
    }
}

// await db.getRecord('user', name), await db.setFields('player', name, {...}), ...
for (const name of Object.keys(OPS)) {
    DatabaseHandler.prototype[name] = async function (...args) {
        return run(OPS[name](...args));
    };
}

Object.assign(DatabaseHandler.prototype, migrationMethods);

export default DatabaseHandler;
