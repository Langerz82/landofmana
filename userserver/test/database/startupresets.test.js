// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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

// The resets at startup: they clear what players have, so a missing key starts one only
// for an old server's data, not for a database restored without its migrations:* keys.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initMigrations, initXpLevelMigration, migrationMethods } from '../../js/database/redis/migrations/index.js';

const run = (name) => new Promise((resolve) => migrationMethods[name](resolve));

// Just what the resets use of Redis. store: { key: text, or a hash's fields }.
function fakeRedis(t, store, failWipe = false) {
    for (const level of ['info', 'warn', 'error']) t.mock.method(console, level, () => {});
    const answer = (value, callback) => (callback ? callback(null, value) : Promise.resolve(value));
    const client = {
        get: (key, callback) => answer(store[key] ?? null, callback),
        set: (key, value, callback) => answer((store[key] = value), callback),
        hget: (key, field, callback) => answer(store[key]?.[field] ?? null, callback),
        scanKeys: (pattern, callback) =>
            answer(Object.keys(store).filter((key) => key.startsWith(pattern.slice(0, -1))), callback),
        multi: () => {
            const fields = [];
            const m = {
                hdel: (key, field) => (fields.push([key, field]), m),
                set: (key, value) => ((store[key] = value), m),
                del: () => m,
                exec: (callback) => {
                    if (failWipe) return callback(new Error('disk full'));
                    for (const [key, field] of fields) delete store[key][field];
                    return answer([], callback);
                }
            };
            return m;
        }
    };
    initMigrations({ client });
    initXpLevelMigration({ client });
    return client;
}
const NEW = '{"base":100,"attack":0}';
const OLD = '100,0,0,0';
const player = (exps = NEW) => ({ newquests: '[1]', completeQuests: '{"2":1}', gold_0: '5', exps });

// [step, key, its done value, what a character has left]
const RESETS = [
    ['purgeStaleNewQuests', 'migrations:newquests_purged', '1', ['completeQuests', 'gold_0', 'exps']],
    ['wipeQuestsOnce', 'migrations:quests_wiped_questid', '1', ['gold_0', 'exps']],
    ['wipeQuestsOnStartup', 'migrations:wipe_quests_entityids', 'false', ['gold_0', 'exps']]
];
const ALL = ['newquests', 'completeQuests', 'gold_0', 'exps'];

for (const [name, key, done, left] of RESETS) {
    // [the key, each character's XP as stored, whether it runs]
    const cases = [
        ['an old server that was updated', undefined, [OLD, OLD], true],
        ['a database restored without its keys', undefined, [NEW, NEW], false],
        ['... with a character that could never be converted', undefined, [OLD, NEW], false],
        ['a new server', undefined, [], false],
        ['one that has done it', done, [OLD, NEW], false],
        ['one told to', 'true', [NEW, NEW], true]
    ];
    for (const [what, value, exps, runs] of cases) {
        test(name + ': ' + what, async (t) => {
            const store = {};
            exps.forEach((e, i) => (store['p:' + i] = player(e)));
            if (value !== undefined) store[key] = value;
            fakeRedis(t, store);
            for (let start = 0; start < 2; start++) {
                assert.equal(await run(name), null);
                assert.equal(store[key], done);
                exps.forEach((e, i) => assert.deepEqual(Object.keys(store['p:' + i]), runs && start === 0 ? left : ALL));
                exps.forEach((e, i) => (store['p:' + i] = player(e))); // new quests: kept at the next start
            }
        });
    }

    test(name + ' is tried again at the next start if it fails', async (t) => {
        for (const value of [undefined, 'true']) {
            const store = { 'p:Bob': player(OLD) };
            if (value) store[key] = value;
            fakeRedis(t, store, true);
            assert.match(String(await run(name)), /disk full/);
            assert.equal(store[key], value);
        }
    });
}

test('xpLevelsOnStartup runs for an old server or when told to', async (t) => {
    const key = 'migrations:xplevels_on_startup';
    const ran = 'migrations:xplevels_curve'; // what a finished run leaves
    for (const [value, exps, runs] of [
        [undefined, OLD, true], [undefined, NEW, false], ['false', OLD, false], ['true', NEW, true]
    ]) {
        const store = { 'p:Bob': player(exps) };
        if (value) store[key] = value;
        fakeRedis(t, store);
        assert.equal(await run('xpLevelsOnStartup'), null);
        assert.deepEqual([store[key], ran in store], ['false', runs], value + ' ' + exps);
        t.mock.restoreAll();
    }
});
