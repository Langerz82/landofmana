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

// World-wide data for DatabaseLogic: auctions, appearance prices, guilds,
// bans and the ranking stats. Mixed into DatabaseLogic.prototype by
// ../databaselogic.js.

import { inBackground } from '../../core/background.js';

// World data -- auctions, guilds, appearance prices, bans -- is held by the
// gameserver and saved back whole. If loading it failed and the gameserver
// carried on with nothing, its next save wrote "nothing" over the real data;
// so a load that hits a database error is retried after this long (and
// logged) until it succeeds.
const WORLD_LOAD_RETRY_MS = 5000;

async function untilLoaded(what, load) {
    for (;;) {
        try {
            return await load();
        } catch (err) {
            console.error(what + ' failed (' + err + ') -- retrying in ' + WORLD_LOAD_RETRY_MS / 1000 + 's.');
        }
        await new Promise((resolve) => setTimeout(resolve, WORLD_LOAD_RETRY_MS).unref());
    }
}

// A whole number >= 0; anything else counts as 0.
const toCount = (v) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
};

export default class WorldLogic {
    loadAuctions(worldKey) {
        return untilLoaded('loadAuctions ' + worldKey, () => this.readAuctions(worldKey));
    }

    // null when no prices are saved yet: the gameserver keeps its defaults.
    loadLooks(worldKey) {
        return untilLoaded('loadLooks ' + worldKey, () => this.readLooks(worldKey));
    }

    loadGuilds(worldKey) {
        return untilLoaded('loadGuilds ' + worldKey, () => this.readGuilds(worldKey));
    }

    // Every ban still in force: [{ username, banTime }, ...] -- the format the
    // gameserver's BanManager expects. Expired bans are removed from the
    // database here.
    async loadBans() {
        const bans = await untilLoaded('loadBans', () => this.readBans());
        const now = Date.now();
        const data = [];
        const expired = [];
        for (const username in bans || {}) {
            const banTime = parseInt(bans[username], 10);
            if (banTime > now) data.push({ username, banTime });
            else expired.push(username);
        }
        if (expired.length > 0) inBackground(this.deleteBans(expired), 'loadBans - removing expired bans');
        return data;
    }

    // [{ username, banTime }, ...] from a gameserver (format-checked). A
    // banTime in the future is a ban (a re-ban overwrites the end time); one
    // that isn't lifts that user's ban (the gameserver's "unbanuser" sends
    // banTime = now). The number of new bans.
    async saveBans(data) {
        console.debug('saveBans');
        const now = Date.now();
        const active = [];
        const lifted = [];
        for (const rec of Array.isArray(data) ? data : []) {
            if (!rec || typeof rec !== 'object') continue;
            if (typeof rec.username !== 'string' || rec.username === '') continue;
            const banTime = parseInt(rec.banTime, 10);
            if (banTime > now) active.push([rec.username, banTime]);
            else lifted.push(rec.username);
        }
        if (active.length === 0 && lifted.length === 0) return 0;
        return this.writeBans(active, lifted);
    }

    // LEADERBOARD
    // Every player's ranking stats, for leaderboard.js:
    // [[name, exp, pk, pd, [achievement totals by index]], ...]. exp is
    // the base exp (exps[0]); pk/pd are pStats[0]/pStats[1] (PvP kills/deaths);
    // the totals are the running achievement totals
    // (shared/js/leaderboardrank.js ranks each one).
    async loadLeaderboardData() {
        const entries = await this.readPlayerRankStats();
        return entries.map(([name, exps, pStats, achievements]) => {
            const totals = [];
            for (const a of achievements) totals[a.index] = toCount(a.total);
            for (let i = 0; i < totals.length; ++i) totals[i] = totals[i] || 0;
            return [name, toCount(exps[0]), toCount(pStats[0]), toCount(pStats[1]), totals];
        });
    }
}
