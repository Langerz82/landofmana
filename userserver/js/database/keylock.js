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

// Per-key locks for read-then-write steps in logic/*.js (add to a
// balance, append to a list, check-then-record an invite): while one holds
// the lock for a key, the next waits its turn, so two of them can't both
// read the old value and the second write lose the first's change.
//
// ONE USERSERVER PER REDIS: these locks live in this process's memory, so
// they only keep out other code in this same userserver. That is enough
// because a userserver is the only thing that writes to its Redis (the
// gameservers go through it) -- never point a second userserver at the
// same Redis database, and don't change balances with redis-cli while it is
// running. (Before, the same steps were Lua scripts run inside Redis.)
//
// withLock(key, (release) => { ...; release(); }) -- call release() exactly
// once, when the last write has finished (also on an error path).

import { keepCallbackErrors, catchCallbackErrors, currentCallbackErrors } from './redis/redisclient.js';

// A lock held this long is probably stuck (a path that never called
// release()); it is logged, not broken.
const STUCK_WARNING_MS = 30 * 1000;

// key -> queue of waiting functions; queue[0] holds the lock.
const queues = new Map();

export function withLock(key, fn) {
    // The waiter runs with the error handler in force here, not that of
    // whoever releases the lock before it (see catchCallbackErrors()).
    const run = keepCallbackErrors();
    let queue = queues.get(key);
    if (!queue) {
        queue = [];
        queues.set(key, queue);
    }
    queue.push((release) =>
        run(() => {
            // FIX: an exception thrown anywhere down the holder's callback
            // chain (a database callback, an encoder...) used to leave the
            // lock held for good -- app/lifecycle.js logs uncaught exceptions and
            // carries on -- so every later change to that account or
            // character waited forever. It now releases the lock, then
            // goes on exactly as before: to the caller's own handler if
            // there is one, else it is thrown (uncaught, logged).
            const outer = currentCallbackErrors();
            catchCallbackErrors(
                (err) => {
                    release();
                    if (outer) outer(err);
                    else throw err;
                },
                () => fn(release)
            );
        })
    );
    if (queue.length === 1) start(key, queue);
}

function start(key, queue) {
    let released = false;
    const stuck = setTimeout(() => {
        console.warn('keylock: ' + key + ' has been held for ' + STUCK_WARNING_MS / 1000 + 's');
    }, STUCK_WARNING_MS);
    if (stuck.unref) stuck.unref();
    const release = () => {
        if (released) return;
        released = true;
        clearTimeout(stuck);
        queue.shift();
        if (queue.length > 0) process.nextTick(start, key, queue);
        else queues.delete(key);
    };
    try {
        queue[0](release);
    } catch (err) {
        release();
        throw err;
    }
}
