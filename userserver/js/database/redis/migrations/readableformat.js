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

// JSON STORAGE FORMAT MIGRATION -- converts the data already in Redis from
// the old comma-joined formats to the JSON described in storageformat.js,
// and back.
//
//   migrateToReadableFormat(callback)
//       Runs at every startup as the last step of migrationReady (redis.js).
//       Skipped once migrations:storage_format is "2". Converts:
//         p:<name>            map, stats, exps, skills, pStats, sprites,
//                             colors, inventory, equipment, bank,
//                             inventory_overflow, newquests, achievements
//         u:<name>            players, ipAddresses, bank,
//                             looks_b64 -> appearances
//         gs:auction-<world>  (set) -> gs:auctions-<world> (JSON string)
//         gs:looks-<world>    prices
//       Only values still in the old format are touched, so it is safe to
//       re-run, and a run that stops part way just carries on next time.
//       The live code reads both formats, so nothing breaks while some
//       records are still old.
//
//   storageFormatStatus(callback)
//       Counts what would be converted; writes nothing. Console:
//       "storageformat status".
//
//   migrateToLegacyFormat(callback)
//       The reverse, for rolling back to a build from before this change.
//       Console: "storageformat down confirm". Run it with no one online,
//       then stop this server straight away -- this version writes the
//       readable format again on every save. Starting this version again
//       converts everything forward again.
//
// Each record's changes go out in one MULTI, so a record is never left
// half converted. Before upgrading a live server, take a Redis backup
// (BGSAVE and copy dump.rdb) as with any data migration.

import {
    STORAGE_FORMAT_KEY,
    STORAGE_FORMAT_VERSION,
    PLAYER_FIELD_CODECS,
    USER_FIELD_CODECS,
    appearancesField,
    legacyLooksField,
    appearancesCodec,
    auctionCodec,
    auctionsKey,
    legacyAuctionsKey,
    pricesCodec,
    itemsCodec,
    questsCodec,
    parseJson
} from '../../storageformat.js';

const LOG = 'storageformat';
const BATCH = 200;

let client;

export function initFormatMigration(deps) {
    client = deps.client;
}

// ---------------------------------------------------------------- helpers

const errText = (e) => (e && e.message ? e.message : JSON.stringify(e));

// Values in the hash fields of every key matching `pattern`, converted by
// `convert(key, values) -> { set: {field: value}, del: [field] }`, in
// batches of BATCH keys (one read MULTI, then one MULTI per changed key).
async function convertHashes(pattern, fields, convert, apply, totals) {
    const keys = await client.scanKeys(pattern);
    totals.records += keys.length;
    for (let start = 0; start < keys.length; start += BATCH) {
        const batch = keys.slice(start, start + BATCH);
        const reads = client.multi();
        for (const key of batch) {
            for (const field of fields) reads.hget(key, field);
        }
        const raw = await reads.exec();

        for (let k = 0; k < batch.length; k++) {
            const key = batch[k];
            const values = {};
            fields.forEach((field, i) => {
                values[field] = raw[k * fields.length + i];
            });
            const change = convert(key, values);
            const setFields = Object.keys(change.set);
            if (setFields.length === 0 && change.del.length === 0) continue;

            totals.changedRecords++;
            totals.changedValues += setFields.length;
            if (!apply) continue;

            const m = client.multi();
            for (const field of setFields) m.hset(key, field, change.set[field]);
            for (const field of change.del) m.hdel(key, field);
            try {
                await m.exec();
            } catch (e) {
                totals.errors++;
                console.error(LOG + ': ' + key + ' failed: ' + errText(e));
            }
        }
    }
}

// Converts each field that has a codec. toReadable: old -> readable, else
// readable -> old.
// Codecs whose old format is itself JSON (a list): a value that isn't a
// JSON list can't be read in either format.
const JSON_LEGACY = new Set([itemsCodec, questsCodec]);

function convertFields(codecs, values, toReadable, change, key) {
    for (const [field, value] of Object.entries(values)) {
        const codec = codecs[field];
        if (!codec || value === null || value === undefined) continue;
        const stored = codec.isStored(value);
        if (toReadable === stored) continue;
        // FIX: an unreadable value (e.g. corrupt item JSON) used to be
        // "converted" to an empty list, destroying the original text. It is
        // left as it is now (the game reads it as empty either way), so it
        // can still be recovered by hand.
        if (toReadable && JSON_LEGACY.has(codec) && value !== '' && !Array.isArray(parseJson(value))) {
            console.warn(
                LOG + ': ' + (key || '?') + ' ' + field + ' is not readable -- left as it is: ' +
                    JSON.stringify(String(value).slice(0, 80))
            );
            continue;
        }
        const next = toReadable
            ? codec.write(codec.fromLegacy(value))
            : codec.toLegacy(JSON.parse(value));
        if (next !== value) change.set[field] = next;
    }
}

const PLAYER_FIELDS = Object.keys(PLAYER_FIELD_CODECS);
const USER_FIELDS = Object.keys(USER_FIELD_CODECS).concat([appearancesField, legacyLooksField]);

function convertPlayer(toReadable) {
    return (key, values) => {
        const change = { set: {}, del: [] };
        convertFields(PLAYER_FIELD_CODECS, values, toReadable, change, key);
        return change;
    };
}

function convertUser(toReadable) {
    return (key, values) => {
        const change = { set: {}, del: [] };
        const plain = Object.assign({}, values);
        delete plain[appearancesField];
        delete plain[legacyLooksField];
        convertFields(USER_FIELD_CODECS, plain, toReadable, change, key);

        const appearances = values[appearancesField];
        const looksB64 = values[legacyLooksField];
        if (toReadable) {
            if (looksB64 !== null && looksB64 !== undefined) {
                // An existing "appearances" is newer (written by a save).
                if (appearances === null || appearances === undefined) {
                    change.set[appearancesField] = appearancesCodec.encode(looksB64);
                }
                change.del.push(legacyLooksField);
            }
        } else if (appearances !== null && appearances !== undefined) {
            change.set[legacyLooksField] = appearancesCodec.decode(appearances);
            change.del.push(appearancesField);
        }
        return change;
    };
}

// gs:auction-<world> sets <-> gs:auctions-<world> JSON strings.
async function convertAuctions(toReadable, apply, totals) {
    const prefix = toReadable ? 'gs:auction-' : 'gs:auctions-';
    const keys = await client.scanKeys(prefix + '*');
    for (const key of keys) {
        const worldKey = key.slice(prefix.length);
        try {
            const type = await client.type(key);
            if (toReadable && type !== 'set') continue;
            if (!toReadable && type !== 'string') continue;
            totals.records++;

            if (toReadable) {
                const newKey = auctionsKey(worldKey);
                if (await client.exists(newKey)) {
                    // Already saved in the new format since; the set is out
                    // of date. Left in place rather than deleted.
                    console.warn(
                        LOG + ': ' + newKey + ' already exists -- left the old ' + key +
                            ' set alone (out of date; delete it by hand once checked).'
                    );
                    continue;
                }
                const records = await client.smembers(key);
                totals.changedRecords++;
                totals.changedValues += records.length;
                if (!apply) continue;
                await (
                    client
                        .multi()
                        .set(newKey, auctionCodec.write(records.map((r) => auctionCodec.fromCsv(r))))
                        .del(key)
                ).exec();
            } else {
                const records = auctionCodec
                    .read(await client.get(key))
                    .map((a) => auctionCodec.toCsv(a));
                const oldKey = legacyAuctionsKey(worldKey);
                totals.changedRecords++;
                totals.changedValues += records.length;
                if (!apply) continue;
                const m = client.multi().del(oldKey);
                for (const rec of records) m.sadd(oldKey, rec);
                m.del(key);
                await m.exec();
            }
        } catch (e) {
            totals.errors++;
            console.error(LOG + ': ' + key + ' failed: ' + errText(e));
        }
    }
}

async function convertLookPrices(toReadable, apply, totals) {
    await convertHashes(
        'gs:looks-*',
        ['prices'],
        (key, values) => {
            const change = { set: {}, del: [] };
            convertFields({ prices: pricesCodec }, values, toReadable, change, key);
            return change;
        },
        apply,
        totals
    );
}

async function runPass(toReadable, apply) {
    const sections = [
        ['players', (t) => convertHashes('p:*', PLAYER_FIELDS, convertPlayer(toReadable), apply, t)],
        ['accounts', (t) => convertHashes('u:*', USER_FIELDS, convertUser(toReadable), apply, t)],
        ['auction lists', (t) => convertAuctions(toReadable, apply, t)],
        ['appearance price lists', (t) => convertLookPrices(toReadable, apply, t)]
    ];
    const report = [];
    let errors = 0;
    for (const [label, run] of sections) {
        const t = { records: 0, changedRecords: 0, changedValues: 0, errors: 0 };
        await run(t);
        errors += t.errors;
        report.push(
            label + ': ' + t.changedRecords + ' of ' + t.records +
                (apply ? ' converted' : ' to convert') +
                (t.errors ? ' (' + t.errors + ' failed)' : '')
        );
    }
    return { report, errors };
}

// ------------------------------------------------------- entry points

// callback(err)
function migrateToReadableFormat(callback) {
    (async () => {
        const current = await client.get(STORAGE_FORMAT_KEY);
        if (current === String(STORAGE_FORMAT_VERSION)) {
            console.info(LOG + ': data is already in the readable format, nothing to do.');
            return;
        }
        console.info(LOG + ': converting saved data to the readable format...');
        const { report, errors } = await runPass(true, true);
        console.info(LOG + ': ' + report.join('; ') + '.');
        if (errors > 0) {
            throw new Error(errors + ' record(s) could not be converted -- see the log above');
        }
        await client.set(STORAGE_FORMAT_KEY, String(STORAGE_FORMAT_VERSION));
        console.info(LOG + ': done -- ' + STORAGE_FORMAT_KEY + ' = ' + STORAGE_FORMAT_VERSION + '.');
    })().then(
        () => callback && callback(null),
        (e) => {
            console.error(LOG + ': ' + errText(e));
            if (callback) callback(e);
        }
    );
}

// callback(err) -- logs what is still in the old format.
function storageFormatStatus(callback) {
    (async () => {
        const current = await client.get(STORAGE_FORMAT_KEY);
        console.info(LOG + ': ' + STORAGE_FORMAT_KEY + ' = ' + (current === null ? 'not set' : current) + '.');
        const { report } = await runPass(true, false);
        console.info(LOG + ': still in the old format -- ' + report.join('; ') + '.');
    })().then(
        () => callback && callback(null),
        (e) => {
            console.error(LOG + ': ' + errText(e));
            if (callback) callback(e);
        }
    );
}

// callback(err)
function migrateToLegacyFormat(callback) {
    (async () => {
        console.info(LOG + ': converting saved data back to the old format...');
        const { report, errors } = await runPass(false, true);
        console.info(LOG + ': ' + report.join('; ') + '.');
        // Marks the data as old-format, so the next start of this version
        // converts it forward again.
        await client.set(STORAGE_FORMAT_KEY, '1');
        if (errors > 0) {
            throw new Error(errors + ' record(s) could not be converted back -- see the log above');
        }
        console.info(
            LOG + ': done. Stop this server now and start the older build -- ' +
                'this one saves in the readable format again.'
        );
    })().then(
        () => callback && callback(null),
        (e) => {
            console.error(LOG + ': ' + errText(e));
            if (callback) callback(e);
        }
    );
}

export const formatMigrationMethods = {
    migrateToReadableFormat,
    migrateToLegacyFormat,
    storageFormatStatus
};
