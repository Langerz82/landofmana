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


// OLD ITEMS -- takes away the weapons and armor from before the current ones
// (OLD_KINDS below). Nothing gave them out any more and they are gone from
// shared/data/items2.json, so the servers and clients no longer know them.
//
//   removeLegacyItems(callback)
//       Runs once at startup, last, when everything is in the readable format.
//       Players get nothing for them. Removed from:
//         p:<name>             inventory, equipment, bank, inventory_overflow,
//                              and the shortcuts to them
//         u:<username>         bank
//         gs:auctions-<world>  listings
//
// What was removed is kept in the hash migrations:legacy_items_backup: one entry
// for each key above, holding { field: [what was taken out of it] }. Each key is
// changed in one MULTI together with its backup. To look at it:
//     redis-cli HGETALL migrations:legacy_items_backup
// and once nobody needs it:
//     redis-cli DEL migrations:legacy_items_backup
//
// Skipped once migrations:legacy_items_removed is "1". After an error it isn't
// set, and the next start carries on. To run it again at the next start:
//     redis-cli DEL migrations:legacy_items_removed
//
// Stop the gameservers too when upgrading: one that keeps running still has its
// online players' items and the auctions in memory, and would save them back.

import { auctionCodec, isPlainObject, itemsCodec, parseJson } from '../../storageformat.js';

const LOG = 'legacyitems';
const DONE_KEY = 'migrations:legacy_items_removed';
const BACKUP_KEY = 'migrations:legacy_items_backup';
const BATCH = 50; // records at a time

// 1-11 Crude Club to Draconian Sword, 12-22 Slingshot to Draconian Bow,
// 23-33 Fur Armor to Draconian Armor.
export const OLD_KINDS = new Set(Array.from({ length: 33 }, (_, i) => i + 1));

const SHORTCUT_ITEM = 1; // a shortcut is [slot, type, id]; the id is then an item kind

let client;

export function initLegacyItemsMigration(deps) {
    client = deps.client;
}

const errText = (e) => (e && e.message ? e.message : JSON.stringify(e));

const isOldItem = (item) => isPlainObject(item) && OLD_KINDS.has(Number(item.kind));
const isOldListing = (listing) => isOldItem(listing.item);
const isOldShortcut = (s) =>
    Array.isArray(s) && Number(s[1]) === SHORTCUT_ITEM && OLD_KINDS.has(Number(s[2]));

// ---- What to take out of one stored value: raw -> { kept: the new value to
// store, removed: [...] }. An unreadable value has nothing removed.

const split = (list, isOld, write) => ({
    kept: write(list.filter((v) => !isOld(v))),
    removed: list.filter(isOld)
});

const splitItems = (raw) => split(itemsCodec.read(raw), isOldItem, itemsCodec.write);
const splitAuctions = (raw) => split(auctionCodec.read(raw), isOldListing, auctionCodec.write);

// { slot: [slot, type, id], ... }, or a list of them in old saves.
function splitShortcuts(raw) {
    const shortcuts = parseJson(raw);
    if (Array.isArray(shortcuts)) return split(shortcuts, isOldShortcut, JSON.stringify);
    const entries = isPlainObject(shortcuts) ? Object.entries(shortcuts) : [];
    return {
        kept: JSON.stringify(Object.fromEntries(entries.filter(([, s]) => !isOldShortcut(s)))),
        removed: entries.map(([, s]) => s).filter(isOldShortcut)
    };
}

const PLAYER_FIELDS = {
    inventory: splitItems,
    equipment: splitItems,
    bank: splitItems,
    inventory_overflow: splitItems,
    shortcuts: splitShortcuts
};
const USER_FIELDS = { bank: splitItems };

// ----

// What was taken out of a key, added to its backup from an earlier run.
function backupText(earlier, removed) {
    const all = parseJson(earlier) || {};
    for (const field in removed) all[field] = [...(all[field] || []), ...removed[field]];
    return JSON.stringify(all);
}

// Cleans the given fields of one hash. Returns { field: [removed, ...] }.
async function cleanHash(key, splitters) {
    const fields = Object.keys(splitters);
    const reads = client.multi().hget(BACKUP_KEY, key);
    for (const field of fields) reads.hget(key, field);
    const [earlier, ...values] = await reads.exec();

    const removed = {};
    const writes = client.multi();
    fields.forEach((field, i) => {
        if (typeof values[i] !== 'string') return;
        const result = splitters[field](values[i]);
        if (result.removed.length === 0) return;
        removed[field] = result.removed;
        writes.hset(key, field, result.kept);
    });
    if (Object.keys(removed).length > 0)
        await writes.hset(BACKUP_KEY, key, backupText(earlier, removed)).exec();
    return removed;
}

// Cleans one world's auctions, a single value.
async function cleanAuctions(key) {
    const [earlier, raw] = await client.multi().hget(BACKUP_KEY, key).get(key).exec();
    const { kept, removed } = splitAuctions(raw);
    if (removed.length === 0) return {};
    await client.multi().set(key, kept).hset(BACKUP_KEY, key, backupText(earlier, { auctions: removed })).exec();
    return { auctions: removed };
}

// Runs clean(key) for every key matching `pattern` and counts what went. One
// that fails is reported and left as it was.
async function cleanAll(pattern, totals, clean) {
    const keys = await client.scanKeys(pattern);
    const cleanOne = async (key) => {
        try {
            const removed = Object.entries(await clean(key));
            if (removed.length === 0) return;
            totals.records++;
            for (const [field, list] of removed) {
                if (field === 'auctions' || field === 'shortcuts') totals[field] += list.length;
                else totals.items += list.length;
            }
            console.info(LOG + ': ' + key + ' -- ' + removed.map(([field, list]) => field + ' ' + list.length).join(', '));
        } catch (e) {
            totals.errors++;
            console.error(LOG + ': ' + key + ' failed, left as it was: ' + errText(e));
        }
    };
    for (let i = 0; i < keys.length; i += BATCH) await Promise.all(keys.slice(i, i + BATCH).map(cleanOne));
}

// `callback(err)`.
export function removeLegacyItems(callback) {
    (async () => {
        if ((await client.get(DONE_KEY)) === '1') return;
        console.info(LOG + ': removing the old items...');
        const totals = { records: 0, items: 0, shortcuts: 0, auctions: 0, errors: 0 };
        await cleanAll('p:*', totals, (key) => cleanHash(key, PLAYER_FIELDS));
        await cleanAll('u:*', totals, (key) => cleanHash(key, USER_FIELDS));
        await cleanAll('gs:auctions-*', totals, cleanAuctions);
        console.info(
            LOG + ': done -- ' + totals.items + ' item(s), ' + totals.auctions + ' auction listing(s) and ' +
                totals.shortcuts + ' shortcut(s) removed from ' + totals.records + ' record(s)' +
                (totals.errors ? ', ' + totals.errors + ' errors' : '') + '. A copy is in ' + BACKUP_KEY + '.'
        );
        if (totals.errors > 0) {
            console.warn(LOG + ': not marked done because of the errors above; it runs again at the next start.');
            return;
        }
        await client.set(DONE_KEY, '1');
    })().then(() => callback(), callback);
}

export const legacyItemsMigrationMethods = { removeLegacyItems };
