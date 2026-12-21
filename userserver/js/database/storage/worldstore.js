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
    // callback(err, auctions) -- the readable list, or the old set of
    // comma-joined records if that's all there is.
    readAuctions(worldKey, callback) {
        this.db.getValue('worldAuctions', worldKey, (err, raw) => {
            if (err) return callback(err);
            if (typeof raw === 'string') return callback(null, auctionCodec.read(raw));
            this.db.setMembers('worldAuctionsLegacy', worldKey, (err2, reply) => {
                if (err2) return callback(err2);
                callback(null, reply.map((rec) => auctionCodec.fromCsv(rec)));
            });
        });
    }

    // Replaces the world's auction list (and drops the old set).
    // callback(worldKey, results, err).
    saveAuctions(worldKey, data, callback) {
        console.info('saveAuctions: ' + JSON.stringify(data));
        this.db.batch(
            [
                ['setValue', 'worldAuctions', worldKey, auctionCodec.write(data)],
                ['remove', 'worldAuctionsLegacy', worldKey]
            ],
            (err, results) => {
                if (err) console.error('saveAuctions: ' + JSON.stringify(err));
                if (callback) callback(worldKey, results, err || null);
            }
        );
    }

    // callback(err, prices or null when none are saved).
    readLooks(worldKey, callback) {
        this.db.getField('worldLooks', worldKey, 'prices', (err, reply) => {
            if (err) return callback(err);
            callback(null, reply ? pricesCodec.read(reply) : null);
        });
    }

    // callback(worldKey, number of new fields, err).
    saveLooks(worldKey, looks, callback) {
        this.db.batch(
            [
                ['remove', 'worldLooks', worldKey],
                ['setFields', 'worldLooks', worldKey, { prices: pricesCodec.write(looks) }]
            ],
            (err, results) => {
                if (err) console.error('saveLooks: ' + JSON.stringify(err));
                if (callback) callback(worldKey, err ? null : results[1], err || null);
            }
        );
    }

    // callback(err, json) -- '' when the world has none saved.
    readGuilds(worldKey, callback) {
        this.db.getValue('worldGuilds', worldKey, (err, reply) => {
            if (err) return callback(err);
            callback(null, typeof reply === 'string' ? reply : '');
        });
    }

    // callback(worldKey, stored, err).
    saveGuilds(worldKey, json, callback) {
        this.db.setValue('worldGuilds', worldKey, json, (err, stored) => {
            if (err) console.error('saveGuilds: ' + JSON.stringify(err));
            if (callback) callback(worldKey, stored, err || null);
        });
    }

    // --- bans: one "bans" record, username -> ban end time (ms).
    readBans(callback) {
        this.db.getRecord('bans', null, callback);
    }

    deleteBans(usernames) {
        this.db.deleteFields('bans', null, usernames);
    }

    // active: [[username, banTime], ...], lifted: [username, ...] -- in one
    // batch. callback(err, number of new bans).
    writeBans(active, lifted, callback) {
        const calls = [];
        if (active.length > 0) {
            calls.push(['setFields', 'bans', null, Object.fromEntries(active.map(([u, t]) => [u, String(t)]))]);
        }
        if (lifted.length > 0) calls.push(['deleteFields', 'bans', null, lifted]);
        this.db.batch(calls, (err, results) => {
            if (err) console.error('writeBans: ' + JSON.stringify(err));
            callback(err || null, !err && active.length > 0 ? results[0] : 0);
        });
    }
}
