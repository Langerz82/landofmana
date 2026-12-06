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

// Ranking rules for the leaderboard, shared by the gameserver (in-game
// RANKINGS window, gameserver/js/world/leaderboard.js) and the userserver
// (public leader.json, userserver/js/leaderboard.js) so both always agree.
//
// rows: [[name, exp, pk, pd], ...] -> [{ key, ranked: [[name, value], ...] }]
// per category, best first. A player only ranks in a category when its value
// there is above 0. Ties go to the alphabetically first name. Player names
// are cleaned in the database itself at startup (sanitizePlayerNames(),
// userserver/js/database/redis/migration.js), and every viewer shows them as
// plain text.

import Types from './gametypes.js';

const kd = (r) => (r[2] > 0 ? r[2] / Math.max(1, r[3]) : 0);

// [key, display value, sort key]
export const LEADERBOARD_CATEGORIES = [
    ['xp', (r) => Types.getLevel(r[1]), (r) => r[1]],
    ['pk', (r) => r[2], (r) => r[2]],
    ['pd', (r) => r[3], (r) => r[3]],
    ['pkd', (r) => Math.round(kd(r) * 100) / 100, kd]
];

// Drops malformed rows and coerces the numbers.
export function cleanLeaderboardRows(rows) {
    const clean = [];
    if (!Array.isArray(rows)) return clean;
    for (const r of rows) {
        if (!Array.isArray(r) || r.length < 4 || typeof r[0] !== 'string') continue;
        clean.push([
            r[0],
            Math.max(0, parseInt(r[1], 10) || 0),
            Math.max(0, parseInt(r[2], 10) || 0),
            Math.max(0, parseInt(r[3], 10) || 0)
        ]);
    }
    return clean;
}

export function rankLeaderboard(rows) {
    const clean = cleanLeaderboardRows(rows);
    return LEADERBOARD_CATEGORIES.map(([key, valueOf, sortOf]) => ({
        key,
        ranked: clean
            .filter((r) => sortOf(r) > 0)
            .sort((a, b) => sortOf(b) - sortOf(a) || (a[0] < b[0] ? -1 : 1))
            .map((r) => [r[0], valueOf(r)])
    }));
}
