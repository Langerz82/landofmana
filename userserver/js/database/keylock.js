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
// running.
//
// await withLock(key, async () => { ... }): runs the function once every
// earlier holder of the key is done, and resolves (or rejects) with its
// outcome. The lock is released either way. A free lock is taken at once, so
// the function's first database call goes out before withLock() returns.
//
// Not re-entrant: never take a key's lock inside a function already holding it.

// A lock held this long is probably stuck (a database call that never
// answers); it is logged, not broken.
const STUCK_WARNING_MS = 30 * 1000;

// key -> settles when the last one in line is done.
const lines = new Map();

export async function withLock(key, fn) {
    const before = lines.get(key);
    let release;
    const mine = new Promise((resolve) => {
        release = resolve;
    });
    lines.set(key, mine);
    if (before) await before;

    const stuck = setTimeout(() => {
        console.warn('keylock: ' + key + ' has been held for ' + STUCK_WARNING_MS / 1000 + 's');
    }, STUCK_WARNING_MS);
    stuck.unref?.();
    try {
        return await fn();
    } finally {
        clearTimeout(stuck);
        if (lines.get(key) === mine) lines.delete(key);
        release();
    }
}
