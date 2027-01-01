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
// Which PvP kills count for the rankings (world.killCount): killing the same player again
// and again doesn't, or a second character would be all it takes to get to the top.

// ms after a kill that counted before the same player can be counted again.
const REPEAT_MS = 10 * 60 * 1000;

class KillCount {
    constructor() {
        this._last = new Map(); // "killer victim" -> when it last counted
    }

    // Whether it counts, now that `killer` has killed `victim`. By name: logging in again
    // doesn't start the time over.
    counts(killer, victim) {
        const now = Date.now();
        for (const [pair, at] of this._last) if (now - at >= REPEAT_MS) this._last.delete(pair);

        const pair = killer.name + ' ' + victim.name;
        if (this._last.has(pair)) return false;
        this._last.set(pair, now);
        return true;
    }
}

export default KillCount;
