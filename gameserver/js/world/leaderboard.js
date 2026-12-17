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

// Player rankings for the RANKINGS window. The userserver rebuilds the list
// from the database every few minutes and sends it here as UW_LEADERBOARD
// (userserver/js/leaderboard.js): [[name, exp, pk, pd], ...]. It is sorted
// once per category when it arrives; a client asks with CW_REQUEST 4 and gets
// WC_LEADERBOARD: for each category the top TOP_COUNT [name, value] rows plus
// the asking player's own rank and value (rank 0 = not ranked).

import { rankLeaderboard } from '../../shared/js/leaderboardrank.js';

const TOP_COUNT = 100;

class Leaderboard {
    constructor() {
        this.categories = []; // [{key, top: [[name, value]], ranks: Map(name -> [rank, value])}]
        this.updated = 0;
    }

    // rows: [[name, exp, pk, pd, [achievement totals]], ...] from the
    // userserver; one category per achievement too (shared/js/leaderboardrank.js).
    load(rows) {
        if (!Array.isArray(rows)) return;
        this.categories = rankLeaderboard(rows).map(({ key, ranked }) => {
            const ranks = new Map();
            ranked.forEach((r, i) => ranks.set(r[0], [i + 1, r[1]]));
            return { key, top: ranked.slice(0, TOP_COUNT), ranks };
        });
        this.updated = Date.now();
    }

    // WC_LEADERBOARD payload for one player: [[key, top, myRank, myValue], ...]
    getFor(playerName) {
        return this.categories.map((c) => {
            const mine = c.ranks.get(playerName) || [0, 0];
            return [c.key, c.top, mine[0], mine[1]];
        });
    }
}

export default Leaderboard;
