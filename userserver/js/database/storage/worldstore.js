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

// World data storage for DatabaseLogic: auctions, appearance prices and guilds
// (per world key), and the userserver-wide bans. Mixed into
// DatabaseLogic.prototype by ../databaselogic.js.

import { auctionCodec, pricesCodec } from '../storageformat.js';

export default class WorldStore {
    // --- world data, per world key
    // The readable list, or the old set of comma-joined records if that's all
    // there is.
    async readAuctions(worldKey) {
        const raw = await this.db.getValue('worldAuctions', worldKey);
        if (typeof raw === 'string') return auctionCodec.read(raw);
        const records = await this.db.setMembers('worldAuctionsLegacy', worldKey);
        return records.map((rec) => auctionCodec.fromCsv(rec));
    }

    // Replaces the world's auction list (and drops the old set).
    async saveAuctions(worldKey, data) {
        console.info('saveAuctions: ' + JSON.stringify(data));
        await this.db.batch([
            ['setValue', 'worldAuctions', worldKey, auctionCodec.write(data)],
            ['remove', 'worldAuctionsLegacy', worldKey]
        ]);
    }

    // The prices, or null when none are saved.
    async readLooks(worldKey) {
        const reply = await this.db.getField('worldLooks', worldKey, 'prices');
        return reply ? pricesCodec.read(reply) : null;
    }

    async saveLooks(worldKey, looks) {
        await this.db.batch([
            ['remove', 'worldLooks', worldKey],
            ['setFields', 'worldLooks', worldKey, { prices: pricesCodec.write(looks) }]
        ]);
    }

    // JSON; '' when the world has none saved.
    async readGuilds(worldKey) {
        const reply = await this.db.getValue('worldGuilds', worldKey);
        return typeof reply === 'string' ? reply : '';
    }

    async saveGuilds(worldKey, json) {
        await this.db.setValue('worldGuilds', worldKey, json);
    }

    // --- bans: one "bans" record, username -> ban end time (ms).
    readBans() {
        return this.db.getRecord('bans', null);
    }

    deleteBans(usernames) {
        return this.db.deleteFields('bans', null, usernames);
    }

    // active: [[username, banTime], ...], lifted: [username, ...] -- in one
    // batch. The number of new bans.
    async writeBans(active, lifted) {
        const calls = [];
        if (active.length > 0) {
            calls.push(['setFields', 'bans', null, Object.fromEntries(active.map(([u, t]) => [u, String(t)]))]);
        }
        if (lifted.length > 0) calls.push(['deleteFields', 'bans', null, lifted]);
        const results = await this.db.batch(calls);
        return active.length > 0 ? results[0] : 0;
    }
}
