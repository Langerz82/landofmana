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

// World data -- auctions, guilds, appearance prices, bans -- is held by the
// gameserver and saved back whole. If loading it failed and the gameserver
// carried on with nothing, its next save wrote "nothing" over the real data;
// so a load that hits a database error is retried after this long (and
// logged) until it succeeds.
const WORLD_LOAD_RETRY_MS = 5000;
const retryWorldLoad = (what, err, retry) => {
    console.error(
        what + ' failed (' + err + ') -- retrying in ' + WORLD_LOAD_RETRY_MS / 1000 + 's.'
    );
    setTimeout(retry, WORLD_LOAD_RETRY_MS).unref();
};

export default class WorldLogic {
    loadAuctions(worldKey, callback) {
        this.readAuctions(worldKey, (err, auctions) => {
            if (err) {
                retryWorldLoad('loadAuctions ' + worldKey, err, () => this.loadAuctions(worldKey, callback));
                return;
            }
            if (callback) callback(worldKey, auctions);
        });
    }

    // No callback when no prices are saved yet: the gameserver keeps its
    // default prices.
    loadLooks(worldKey, callback) {
        this.readLooks(worldKey, (err, prices) => {
            if (err) {
                retryWorldLoad('loadLooks ' + worldKey, err, () => this.loadLooks(worldKey, callback));
                return;
            }
            if (prices && callback) callback(worldKey, prices);
        });
    }

    loadGuilds(worldKey, callback) {
        this.readGuilds(worldKey, (err, json) => {
            if (err) {
                retryWorldLoad('loadGuilds ' + worldKey, err, () => this.loadGuilds(worldKey, callback));
                return;
            }
            if (callback) callback(worldKey, json);
        });
    }

    // Every ban still in force: callback([{ username, banTime }, ...]) -- the
    // format the gameserver's BanManager expects. Expired bans are removed
    // from the database here.
    loadBans(callback) {
        this.readBans((err, bans) => {
            if (err) {
                retryWorldLoad('loadBans', err, () => this.loadBans(callback));
                return;
            }
            const now = Date.now();
            const data = [];
            const expired = [];
            for (const username in bans || {}) {
                const banTime = parseInt(bans[username], 10);
                if (!(banTime > now)) {
                    expired.push(username);
                    continue;
                }
                data.push({ username, banTime });
            }
            if (expired.length > 0) this.deleteBans(expired);
            if (callback) callback(data);
        });
    }

    // [{ username, banTime }, ...] from a gameserver (format-checked). A
    // banTime in the future is a ban (a re-ban overwrites the end time); one
    // that isn't lifts that user's ban (the gameserver's "unbanuser" sends
    // banTime = now). callback(number of new bans, err).
    saveBans(data, callback) {
        console.info('saveBans');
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
        if (active.length === 0 && lifted.length === 0) {
            if (callback) callback(0);
            return;
        }
        // FIX: the callback always runs -- without it the world's "bans
        // saved" flag never got set and a shutdown waited out its timeout.
        this.writeBans(active, lifted, (err, count) => {
            if (callback) callback(count, err || null);
        });
    }

    // LEADERBOARD
    // Every player's ranking stats, for leaderboard.js: callback(rows) with
    // rows = [[name, exp, pk, pd, [achievement totals by index]], ...]. exp is
    // the base exp (exps[0]); pk/pd are pStats[0]/pStats[1] (PvP kills/deaths),
    // each a whole number >= 0; the totals are the running achievement totals
    // (shared/js/leaderboardrank.js ranks each one). On an error, callback(null).
    loadLeaderboardData(callback) {
        this.readPlayerRankStats((err, entries) => {
            if (err) {
                console.warn('loadLeaderboardData: ' + JSON.stringify(err));
                if (callback) callback(null);
                return;
            }
            const toInt = (v) => {
                const n = parseInt(v, 10);
                return Number.isFinite(n) && n > 0 ? n : 0;
            };
            const rows = entries.map(([name, exps, pStats, achievements]) => {
                const totals = [];
                for (const a of achievements) totals[a.index] = toInt(a.total);
                for (let i = 0; i < totals.length; ++i) totals[i] = totals[i] || 0;
                return [name, toInt(exps[0]), toInt(pStats[0]), toInt(pStats[1]), totals];
            });
            if (callback) callback(rows);
        });
    }
}
