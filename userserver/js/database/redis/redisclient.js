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

// The one place that talks to the "redis" package (node-redis 6). Everything
// else in database/ uses the RedisClient below, which keeps the replies the
// old node-redis 3 client gave, so the data code didn't have to change what
// it does with them -- only how it waits for them (await instead of a
// callback):
//
//   - methods are lowercase and take the same arguments as before
//     (client.hset(key, field, value), client.scan(cursor, 'MATCH', p)),
//     numbers/booleans/Dates are sent as strings, and an array argument is
//     spread (client.del([a, b]) === client.del(a, b));
//   - like node-redis 3, a command with an undefined, null or object
//     argument is not sent: it fails with a TypeError (so a missing value
//     is never stored as the text "undefined"/"null"). Inside a MULTI only
//     that command is skipped -- its reply slot holds the TypeError and the
//     rest still run, as node-redis 3 did;
//   - hgetall() gives an object, or null when the hash doesn't exist;
//   - every other reply is the plain RESP2 value (string, number, null,
//     array), e.g. scan() -> [cursor, [keys]];
//   - multi() chains the same lowercase methods, and exec() resolves with
//     the array of replies. If any queued command fails, exec() rejects
//     (node-redis 3 put that error inside the replies array instead).
//
// Commands sent before the connection is up wait for it (node-redis 3
// queued them too), so the startup migrations can start straight away.
//
// to(promise) -> [err, value] lets the data code keep its error-first
// shape: `const [err, reply] = await to(client.hget(k, f)); if (err) ...`.
// fire(promise) starts a command nobody waits for (and logs a failure).

import { createClient } from 'redis';

// Every command the data code uses. Add a name here to use a new one.
const COMMANDS = [
    'get',
    'set',
    'del',
    'exists',
    'expire',
    'keys',
    'type',
    'renamenx',
    'hset',
    'hsetnx',
    'hget',
    'hgetall',
    'hdel',
    'hincrby',
    'sadd',
    'srem',
    'smembers',
    'sismember',
    'zrem',
    'scan',
    'eval'
];

// Arguments as node-redis 3 sent them: arrays spread one level, Buffers
// as-is, Dates and everything else (numbers, booleans) as a string. Throws a
// TypeError, as node-redis 3 refused the command, for undefined, null or any
// other object -- including inside a spread array.
function flattenArgs(name, args) {
    const out = [];
    const push = (v) => {
        if (typeof v === 'string') out.push(v);
        else if (Buffer.isBuffer(v)) out.push(v);
        else if (v instanceof Date) out.push(v.toString());
        else if (v === undefined || v === null || typeof v === 'object') {
            throw new TypeError(
                'redis: the ' + name.toUpperCase() + ' command has an invalid argument (' +
                    (v === null ? 'null' : typeof v) + '); only strings, numbers, ' +
                    'booleans, Dates, Buffers and arrays of those are sent.'
            );
        } else out.push(String(v));
    };
    for (const a of args) {
        if (Array.isArray(a)) a.forEach(push);
        else push(a);
    }
    return out;
}

// Reply shapes node-redis 3 gave that differ from the raw RESP2 reply.
const TRANSFORMS = {
    // [f1, v1, f2, v2, ...] -> { f1: v1, f2: v2 }, or null when empty.
    hgetall(reply) {
        if (!Array.isArray(reply)) return reply;
        if (reply.length === 0) return null;
        const obj = {};
        for (let i = 0; i < reply.length; i += 2) obj[reply[i]] = reply[i + 1];
        return obj;
    }
};

const transform = (name, reply) =>
    TRANSFORMS[name] ? TRANSFORMS[name](reply) : reply;

// Starts a command without waiting for it; a failure is logged the way
// node-redis 3 reported an error for a command sent without a callback.
export function fire(promise) {
    promise.catch((err) => console.error('Redis error: ' + err));
}

export function to(promise) {
    return promise.then(
        (value) => [null, value],
        (err) => [err || new Error('redis command failed'), undefined]
    );
}

class Multi {
    constructor(owner) {
        this.owner = owner;
        this.queued = [];
    }

    async exec() {
        await this.owner.ready;
        // A command with an invalid argument is left out (its reply is the
        // TypeError) and the rest run, as node-redis 3 did.
        const results = new Array(this.queued.length);
        const sent = [];
        const m = this.owner.client.multi();
        this.queued.forEach(([name, args], i) => {
            let flat;
            try {
                flat = flattenArgs(name, args);
            } catch (err) {
                console.error(err.message + ' Skipped inside MULTI.');
                results[i] = err;
                return;
            }
            m.addCommand([name.toUpperCase(), ...flat]);
            sent.push(i);
        });
        if (sent.length === 0) return results;
        const replies = await m.exec();
        sent.forEach((i, k) => {
            results[i] = transform(this.queued[i][0], replies[k]);
        });
        return results;
    }
}

export class RedisClient {
    // config: redis_host, redis_port, redis_password (all from config.json).
    constructor(config) {
        this.config = config;
        this.client = this._create(config.redis_password || undefined);
        // Resolves once connected (_connect() keeps retrying).
        this.ready = this._connect();
    }

    _create(password) {
        const client = createClient({
            // RESP2: works with every Redis version, and gives the reply
            // shapes this code expects (node-redis 6 defaults to RESP3).
            RESP: 2,
            socket: {
                host: this.config.redis_host,
                port: this.config.redis_port,
                noDelay: true
            },
            ...(password ? { password } : {})
        });
        client.on('error', (err) => {
            console.error('Redis error: ' + err);
        });
        return client;
    }

    // Connects, and keeps trying. A refused or dropped socket is retried by
    // node-redis itself, but a failure during the handshake -- a wrong
    // password, or Redis still loading its data after a restart -- makes
    // connect() fail outright. FIX: that used to leave every command
    // failing until this server was restarted (node-redis 3 retried); now
    // it is logged and retried every RETRY_MS. Commands wait meanwhile.
    async _connect() {
        const RETRY_MS = 5000;
        let password = this.config.redis_password || undefined;
        for (;;) {
            try {
                await this.client.connect();
                return;
            } catch (err) {
                const msg = String((err && err.message) || err);
                try {
                    await this.client.disconnect();
                } catch (e) {
                    // already closed
                }
                // node-redis 3 only warned when a password was configured
                // but the server has none; node-redis 6 fails the
                // connection. Keep the old behaviour: connect without one.
                if (password && /no password is set|without any password configured/i.test(msg)) {
                    console.warn(
                        'Redis: redis_password is set but the server has no password -- connecting without one.'
                    );
                    password = undefined;
                } else {
                    console.error(
                        'Redis: could not connect (' + msg + ') -- retrying in ' + RETRY_MS / 1000 + 's.'
                    );
                    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
                }
                this.client = this._create(password);
            }
        }
    }

    // Runs one command: client.command('hget', [key, field]).
    async command(name, args) {
        const flat = flattenArgs(name, args);
        await this.ready;
        const reply = await this.client.sendCommand([name.toUpperCase(), ...flat]);
        return transform(name, reply);
    }

    multi() {
        return new Multi(this);
    }

    // hget for one field, or (with an array of fields) every field in one
    // MULTI -> array of values.
    hgetarray(hash, key) {
        if (Array.isArray(key)) {
            const m = this.multi();
            for (const k of key) m.hget(hash, k);
            return m.exec();
        }
        return this.hget(hash, key);
    }

    // Every key matching `pattern`, using SCAN in batches rather than KEYS
    // (which blocks Redis for the whole keyspace walk). No point-in-time
    // guarantee: a key added or removed mid-scan may or may not be listed.
    async scanKeys(pattern) {
        let cursor = '0';
        let found = [];
        do {
            const reply = await this.scan(cursor, 'MATCH', pattern, 'COUNT', 1000);
            cursor = String(reply[0]);
            found = found.concat(reply[1]);
        } while (cursor !== '0');
        return found;
    }

    async quit() {
        await this.ready;
        await this.client.close();
    }
}

for (const name of COMMANDS) {
    RedisClient.prototype[name] = function (...args) {
        return this.command(name, args);
    };
    Multi.prototype[name] = function (...args) {
        this.queued.push([name, args]);
        return this;
    };
}
