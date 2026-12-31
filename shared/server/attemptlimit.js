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

// How often something may be done: at most `limit` times in the last `windowMs`, by
// each address, account... In memory only: a restart starts again, which is fine for a
// cooldown.
//
//     const guests = new AttemptLimit(5, HOUR_MS, addressGroup);
//     if (!guests.take(ip)) return refuse();

const SWEEP_MS = 5 * 60 * 1000;
const all = new Set();

export default class AttemptLimit {
    // limit: a number, or a function returning it (a setting). keyOf: what counts as
    // the same one (ws/connectionlimit.js addressGroup() for addresses).
    constructor(limit, windowMs, keyOf = String) {
        this.limit = typeof limit === 'function' ? limit : () => limit;
        this.windowMs = windowMs;
        this.keyOf = keyOf;
        this.times = new Map(); // key -> when, oldest first
        all.add(this);
    }

    _recent(key) {
        const now = Date.now();
        const times = (this.times.get(key) || []).filter((t) => now - t < this.windowMs);
        if (times.length > 0) this.times.set(key, times);
        else this.times.delete(key);
        return times;
    }

    // Whether there is no attempt left.
    isReached(who) {
        return this._recent(this.keyOf(who)).length >= this.limit();
    }

    // Counts one, also past the limit.
    add(who) {
        const key = this.keyOf(who);
        const times = this._recent(key);
        times.push(Date.now());
        // (no more are needed to know that it is reached)
        if (times.length > Math.max(1, this.limit())) times.shift();
        this.times.set(key, times);
    }

    // Counts one if there is one left: something to give back, or null.
    take(who) {
        if (this.isReached(who)) return null;
        const place = { key: this.keyOf(who), time: Date.now() };
        this.times.set(place.key, [...(this.times.get(place.key) || []), place.time]);
        return place;
    }

    // One that shouldn't count after all. `place`: from take(), or null.
    giveBack(place) {
        const times = place && this.times.get(place.key);
        const i = times ? times.indexOf(place.time) : -1;
        if (i >= 0) times.splice(i, 1);
    }

    // Starts again for this one.
    clear(who) {
        this.times.delete(this.keyOf(who));
    }
}

// Those that have run out would otherwise stay for good.
setInterval(() => {
    for (const limit of all) for (const key of [...limit.times.keys()]) limit._recent(key);
}, SWEEP_MS).unref();
