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

// Date.now() for the whole gameserver, but never going back.
//
// The scheduler's timers, how far a player may have walked, when a held move is due
// and the packet limit all compare one Date.now() with a later one. When the
// computer's clock is set back (by hand, or to correct it), the later one is the
// smaller: players can't move and respawns don't come until the clock has caught
// up, an hour if it was set back an hour. So from then on this keeps counting from
// where it was. It stays ahead of the computer's clock by as much, until the server
// is started again.
//
// (Dates people read, and the day of the daily tasks, are from new Date(), the
// computer's clock as it is.)

// Less than this isn't worth a line in the log.
const LOG_FROM_MS = 1000;

// source: returns the time in ms. onBack: told how many ms it went back.
export function steadyClock(source, onBack = () => {}) {
    let last = -Infinity;
    let ahead = 0;
    return () => {
        const now = source() + ahead;
        if (now >= last) {
            last = now;
            return now;
        }
        const back = last - now;
        ahead += back;
        onBack(back);
        return last;
    };
}

// Called once, first thing (main.js).
export function installSteadyClock() {
    Date.now = steadyClock(Date.now, (back) => {
        if (back < LOG_FROM_MS) return;
        console.warn(
            'The clock of this computer was set back ' + Math.round(back / 1000) +
                ' seconds. The game goes on from where it was.'
        );
    });
}
