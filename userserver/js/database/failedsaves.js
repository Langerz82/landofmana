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
// Keeps the data of saves the database didn't take, so that it can be stored by
// hand. Every write that would otherwise lose game data goes through
// keepIfLost(): one that fails, or that is still waiting when the server stops,
// is written to the logs opened by app/bootstrap.js --
//   failed_saves.log        the DatabaseLogic calls, for any database (savelog.js)
//   failed_saves_redis.log  redis-cli commands (redis/redissavelog.js)

import { AsyncLocalStorage } from 'async_hooks';

let logs = []; // nothing is written until openFailedSaves()
let lastId = 0;
// Set while runFailedSave() stores an entry again: its place in the logs is
// runFailedSave()'s to settle.
const storingAgain = new AsyncLocalStorage();
const inProgress = new Set();

function record(save, why) {
    lastId++;
    for (const log of logs) log.record(lastId, save, why);
    if (logs.length > 0) {
        console.error(
            'Not saved: ' + save.parts.map((part) => part.name).join(', ') +
                '. The data is in ' + logs.map((log) => log.fileName).join(' and ') + '.'
        );
    }
}

// Runs a write, and logs its data if it fails (the error still goes to the
// caller). saves: what it writes, each
//   { logic,   () => the DatabaseLogic calls that make it: [[method, ...args], ...]
//     parts,   what they store: [{ name, stored }], where a later save of the same
//              name ('character Bob') replaces an earlier one, and stored() gives
//              the db.batch() calls
//     once }   it adds to a value: every one counts, and none replaces another
export async function keepIfLost(saves, run) {
    if (storingAgain.getStore()) return run();
    inProgress.add(saves);
    try {
        const result = await run();
        for (const save of saves) for (const log of logs) log.saved(save);
        return result;
    } catch (err) {
        for (const save of saves) record(save, err);
        throw err;
    } finally {
        inProgress.delete(saves);
    }
}

// The data of these names is gone on purpose.
export function dropFailedSaves(names, why) {
    for (const log of logs) log.drop(names, why);
}

function recordUnfinished() {
    for (const saves of inProgress) {
        for (const save of saves) record(save, 'the server stopped before the database answered');
    }
    inProgress.clear();
}

// The name of a character's place on its account's list, for the logs.
export const listingOf = (username, playerName) => playerName + ' on the character list of ' + username;

// The calls that add to a value: they are kept with `once`.
const ADDING = ['addPlayerGoldOffline', 'addUserGemsOffline'];

// What still needs storing, in order: [{ id, names, title, calls, once }]
// (savelog.js).
export function listFailedSaves() {
    if (logs.length === 0) return [];
    return logs[0].waitingEntries().map((entry) => ({
        ...entry,
        once: !!entry.calls && entry.calls.some(([method]) => ADDING.includes(method))
    }));
}

// Stores an entry of listFailedSaves() by making its calls again, and takes it out
// of the logs. If that fails (it rejects), the entry stays.
export async function runFailedSave({ id, names, calls, once }, dbLogic) {
    await storingAgain.run(true, async () => {
        for (const [method, args] of calls) {
            if ((await dbLogic[method](...args)) === false) throw new Error('there is no such character');
        }
    });
    for (const log of logs) log.stored(id, once ? [] : names);
}

// saveLog: the log for any database (SaveLog); databaseLogs: the database's own.
export function openFailedSaves(saveLog, ...databaseLogs) {
    logs = saveLog ? [saveLog, ...databaseLogs] : [];
    lastId = Math.max(0, ...logs.map((log) => log.lastId()));
    process.off('exit', recordUnfinished);
    process.on('exit', recordUnfinished);
    for (const log of logs) {
        if (log.waiting.size > 0)
            console.warn(log.fileName + ' has data that was never saved: ' + [...log.waiting].join('; '));
    }
}
