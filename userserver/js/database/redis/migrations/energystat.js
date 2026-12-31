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

// THE ENERGY STAT -- takes it out of every character's saved stats: the game has
// no energy any more, and the gameserver knows nothing of it.
//
//   removeEnergyStat(callback)
//       Runs once at startup, after everything is in the readable format.
//       {"attack":2,"defense":2,"health":2,"energy":2,"luck":2,"free":0} becomes
//       {"attack":2,"defense":2,"health":2,"luck":2,"free":0}. Players lose
//       nothing: energy did nothing, it came with the levels, and no points
//       could be spent on it. There is no backup, as it can be worked out from
//       the level (storageformat.js statsCodec.toLegacy() does for a rollback).
//
// Skipped once migrations:energy_stat_removed is "1". After an error it isn't set,
// and the next start carries on. To run it again at the next start:
//     redis-cli DEL migrations:energy_stat_removed

import { hasEnergy, parseJson, statsCodec } from '../../storageformat.js';

const LOG = 'energystat';
const DONE_KEY = 'migrations:energy_stat_removed';
const BATCH = 200; // characters at a time

let client;

export function initEnergyStatMigration(deps) {
    client = deps.client;
}

const errText = (e) => (e && e.message ? e.message : JSON.stringify(e));

// `callback(err)`.
export function removeEnergyStat(callback) {
    (async () => {
        if ((await client.get(DONE_KEY)) === '1') return;
        console.info(LOG + ': taking the energy stat out of the saved characters...');
        const keys = await client.scanKeys('p:*');
        let changed = 0;
        let errors = 0;
        const clean = async (key, raw) => {
            const stats = parseJson(raw);
            if (!hasEnergy(stats)) return;
            try {
                await client.hset(key, 'stats', statsCodec.write(stats));
                changed++;
            } catch (e) {
                errors++;
                console.error(LOG + ': ' + key + ' failed, left as it was: ' + errText(e));
            }
        };
        for (let i = 0; i < keys.length; i += BATCH) {
            const batch = keys.slice(i, i + BATCH);
            const reads = client.multi();
            for (const key of batch) reads.hget(key, 'stats');
            const values = await reads.exec();
            await Promise.all(batch.map((key, k) => clean(key, values[k])));
        }
        console.info(
            LOG + ': done -- ' + changed + ' of ' + keys.length + ' character(s) changed' +
                (errors ? ', ' + errors + ' errors' : '') + '.'
        );
        if (errors > 0) {
            console.warn(LOG + ': not marked done because of the errors above; it runs again at the next start.');
            return;
        }
        await client.set(DONE_KEY, '1');
    })().then(() => callback(), callback);
}

export const energyStatMigrationMethods = { removeEnergyStat };
