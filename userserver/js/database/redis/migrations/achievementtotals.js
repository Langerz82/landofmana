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


// ACHIEVEMENT RUNNING TOTALS -- rewrites every character's saved achievements
// from { index, rank, count } (count = progress in the current rank) to
// { index, total } (everything counted towards it, ever). The rank is worked
// out from the total (shared/js/achievementtotals.js), so nobody's rank or
// progress changes.
//
//   migrateAchievementTotals(callback)
//       Runs at every startup, after the readable storage format conversion
//       (which already writes totals for records still in the old CSV form).
//       Skipped once migrations:achievement_totals is "1". Only records still
//       holding rank + count are touched, so it is safe to re-run, and a run
//       that stops part way carries on next time. The game reads both forms
//       meanwhile (storageformat.js achievementsCodec.read()).
//
//   achievementTotalsDown(callback)
//       The reverse, for rolling back to a build from before running totals.
//       Console: "achievementtotals down confirm". Run it with no one online,
//       then stop this server straight away -- this version saves totals
//       again. Starting this version again converts everything forward again.
//
// Take a Redis backup (BGSAVE and copy dump.rdb) before upgrading a live
// server, as with any data migration.

import { achievementsCodec, parseJson } from '../../storageformat.js';
import { toAchievementRankCount, toAchievementTotal } from '../../../../shared/js/achievementtotals.js';

const LOG = 'achievementtotals';
const DONE_KEY = 'migrations:achievement_totals';
const BATCH = 200;
const FIELD = 'achievements';

let client;

export function initAchievementTotalsMigration(deps) {
    client = deps.client;
}

const errText = (e) => (e && e.message ? e.message : JSON.stringify(e));

// Every p:<name> achievements value; convert(raw) -> the new value, or null to
// leave it. Returns { records, changed, errors }.
async function convertAll(convert) {
    const totals = { records: 0, changed: 0, errors: 0 };
    const keys = await client.scanKeys('p:*');
    for (let start = 0; start < keys.length; start += BATCH) {
        const batch = keys.slice(start, start + BATCH);
        const reads = client.multi();
        for (const key of batch) reads.hget(key, FIELD);
        const raw = await reads.exec();
        for (let i = 0; i < batch.length; i++) {
            const value = raw[i];
            if (value === null || value === undefined || value === '') continue;
            totals.records++;
            let next;
            try {
                next = convert(value);
            } catch (e) {
                totals.errors++;
                console.error(LOG + ': ' + batch[i] + ' could not be read -- left as it is: ' + errText(e));
                continue;
            }
            if (next === null || next === value) continue;
            try {
                await client.hset(batch[i], FIELD, next);
                totals.changed++;
            } catch (e) {
                totals.errors++;
                console.error(LOG + ': ' + batch[i] + ' failed: ' + errText(e));
            }
        }
    }
    return totals;
}

const report = (what, t) =>
    console.info(LOG + ': ' + what + ' -- ' + t.records + ' characters read, ' + t.changed +
        ' converted' + (t.errors ? ', ' + t.errors + ' errors' : '') + '.');

export function migrateAchievementTotals(callback) {
    (async () => {
        if ((await client.get(DONE_KEY)) === '1') return;
        console.info(LOG + ': converting saved achievements to running totals...');
        const t = await convertAll((raw) =>
            achievementsCodec.hasRankCount(raw) ? achievementsCodec.write(achievementsCodec.read(raw)) : null
        );
        report('done', t);
        if (t.errors > 0) {
            console.warn(LOG + ': not marked done because of the errors above; it runs again at the next start.');
            return;
        }
        await client.set(DONE_KEY, '1');
    })().then(() => callback(), callback);
}

// Totals -> the JSON form from before running totals ({ index, rank, count }).
export function achievementTotalsDown(callback) {
    (async () => {
        console.info(LOG + ': converting saved achievements back to rank + count...');
        const t = await convertAll((raw) => {
            if (!achievementsCodec.isStored(raw)) return null; // old CSV: already rank + count
            const list = parseJson(raw);
            if (!list.some((a) => a && typeof a === 'object' && a.total !== undefined)) return null;
            return JSON.stringify(
                list.map(toAchievementTotal).filter((a) => a !== null).map(toAchievementRankCount)
            );
        });
        report('down done', t);
        await client.del(DONE_KEY);
        console.info(LOG + ': ' + DONE_KEY + ' cleared. Stop this server now and start the older build.');
    })().then(() => callback(), callback);
}

export const achievementTotalsMigrationMethods = {
    migrateAchievementTotals,
    achievementTotalsDown
};
