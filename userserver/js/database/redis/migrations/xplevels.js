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

// XP-CURVE MIGRATION -- the "xplevels" console command (main.js).
// Also runs once automatically at startup (xplevels.js, xpLevelsOnStartup),
// controlled by the Redis key migrations:xplevels_on_startup: missing or
// "true" -> run, then it's set to "false". Re-arm with
//     redis-cli SET migrations:xplevels_on_startup true
//
// Run this after changing the XP-per-level table in shared/js/gametypes.js
// (Types.expForLevel and friends). Only raw XP is saved (p:<name> "exps"),
// and levels are recalculated from it, so a new curve can move every
// existing character up or down a level. Two saved things depend on the
// level and are fixed here:
//
//   1. "stats" (attack,defense,health,energy,luck,free). The gameserver's
//      playerpersistence.js _loadPStats() checks the stat total against the
//      level (Types.statTotalForLevel(): 10 per level up to 4, then 5 free
//      points per level) and, if it doesn't
//      match, resets the player to the default layout. This migration
//      resets EVERY character to that default layout for their new level
//      (Types.defaultStatsForLevel() in shared/js/gametypes.js -- same
//      values levelUp() would have given them):
//        - below level 5 (Types.STAT_POINTS_LEVEL): each stat = 2 * level,
//          free = 0.
//        - level 5+: each stat = 8, the rest as free points for the player
//          to spend again.
//      Characters already exactly on the default layout are left alone.
//   2. "equipment". Equipment.canEquip() only checks the level when an
//      item is put on, so a character who drops a level keeps wearing gear
//      they no longer qualify for. Such items are moved to the lowest free
//      inventory slot (30), else the lowest free bank slot (the shared
//      u:<user> "bank" if the account has one, else the legacy p:<name>
//      "bank" -- same rule as migrateInventorySize()), else left equipped
//      and reported. Nothing is ever deleted.
//
// Everything else derived from XP (attack/defense/move/weapon/skill levels,
// leaderboard levels, HP/EP max) is recalculated on load and needs nothing.
//
// SAFETY
//   - "xplevels" / "xplevels dry" writes nothing; it prints what would
//     change.
//   - Accounts are processed one at a time, and each account's writes go
//     out in a single MULTI (atomic).
//   - Before anything is written, the original values are copied into the
//     migrations:xplevels_backup hash (HSETNX, so repeat runs never
//     overwrite the first, pre-migration copy). "xplevels undo confirm"
//     restores them. Only undo right after a run: it puts back the old
//     inventory/bank too, so anything a player gained since would be lost.
//   - Refuses to run while anyone is online (their in-memory stats would be
//     saved straight back over the fix). With "force" it runs anyway and
//     skips every account that's online, checked again right before each
//     account is written.
//   - Re-running resets stat points again, so players who have re-spent
//     their free points since the last run would have to spend them again.
//
// The gameserver must be running the SAME gametypes.js as this userserver,
// or the gameserver will compute different levels and reset stats anyway.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
// Saved values can be in the old or the readable storage format; both are
// read, and writes use the readable one (storageformat.js).
import {
    statsCodec,
    expsCodec,
    itemsCodec,
    nameListCodec,
    toNamed,
    STAT_FIELDS
} from '../../storageformat.js';
import { Types } from '../../../common.js';
import { to } from '../redisclient.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const BACKUP_KEY = 'migrations:xplevels_backup';
const CURVE_KEY = 'migrations:xplevels_curve';
// When the current backup was taken (ms), shown by undo.
const BACKUP_TIME_KEY = 'migrations:xplevels_backup_time';
// Set while a run that has started writing hasn't finished every account
// (errors, or online accounts skipped). The next run then adds to that
// backup instead of replacing it, since it holds the original values of the
// accounts the unfinished run already changed.
const BACKUP_OPEN_KEY = 'migrations:xplevels_backup_open';
const LOG = 'xplevels';

const inventorySlots = 30; // format.js getItemSlots(0)
const bankSlots = 96; // format.js getItemSlots(1)
const weaponSlot = 4; // gameserver equipment.js

let client;

export function initXpLevelMigration(deps) {
    client = deps.client;
}

// ---------------------------------------------------------------- helpers

// Item level requirements, built the same way gameserver/js/data/itemdata.js
// does: armour and weapons both use `level`, falling back to `modifier`
// (as ItemTypes.getWeaponLevel() does). Loaded lazily so a
// missing file only disables the equipment check instead of the server.
let itemReqCache = null;
function getItemRequirements() {
    if (itemReqCache) return itemReqCache;
    const file = path.join(__dirname, '../../../../shared/data/items2.json');
    try {
        const items = JSON.parse(fs.readFileSync(file, 'utf8'));
        itemReqCache = {};
        for (const it of items) {
            const modifier = it.modifier ? it.modifier : 0;
            itemReqCache[it.id] = {
                name: it.name,
                armour: it.level !== undefined ? it.level : modifier,
                weapon: it.level !== undefined ? it.level : modifier
            };
        }
    } catch (e) {
        console.warn(
            LOG + ': could not read ' + file + ' (' + e.message +
                ') -- equipment level check disabled for this run.'
        );
        itemReqCache = null;
    }
    return itemReqCache;
}

// Saved stats/exps (JSON object, or old comma-joined text) -> array of ints,
// or null when missing/invalid.
const parseInts = (codec, raw) => {
    const values = codec.toArray(raw);
    if (!values || values.length === 0) return null;
    const out = values.map((v) => parseInt(v, 10));
    return out.some((v) => Number.isNaN(v)) ? null : out;
};

const parseItems = (json) => {
    if (typeof json !== 'string' || json === '') return [];
    const rows = itemsCodec.toRows(json);
    if (rows === null) return null; // invalid -- caller leaves this store alone
    return rows.filter((it) => Array.isArray(it) && it.length > 0);
};

const requiredStatTotal = (lvl) => Types.statTotalForLevel(lvl);

// Same function the gameserver uses, with a guard: getLevel(NaN) returns 50.
const levelFromExp = (exp) =>
    Number.isFinite(exp) && exp > 0 ? Types.getLevel(exp) : 1;

// Default stat layout for `lvl` -- [atk,def,hp,ep,luck,free] -- or null
// when the saved stats already are exactly that.
function fixStats(stats, lvl) {
    const layout = Types.defaultStatsForLevel(lvl);
    if (layout.every((v, i) => v === stats[i])) return null;
    return { stats: layout };
}

function takeFreeSlot(items, max) {
    const used = new Set(items.map((it) => Number(it[0])));
    for (let i = 0; i < max; i++) if (!used.has(i)) return i;
    return -1;
}

// ------------------------------------------------------------- the pass

// mode: 'dry' | 'run'. isOnline(username) -> bool, checked right before
// each account is written.
async function runXpLevelPass(mode, isOnline) {
    let backupStarted = false;
    const apply = mode === 'run';
    const reqs = getItemRequirements();
    const userKeys = await client.scanKeys('u:*');

    const totals = {
        accounts: userKeys.length, players: 0,
        statsFixed: 0, gearToInventory: 0, gearToBank: 0,
        gearKept: 0, skippedOnline: 0, skippedBadData: 0, errors: 0
    };

    for (const uKey of userKeys) {
        const username = uKey.slice(2);
        try {
            const [playersCsv, accountBankJson] = await (
                client.multi().hget(uKey, 'players').hget(uKey, 'bank')
            ).exec();
            // Each name once: a name listed twice used to count that
            // character twice (duplicated items/gold).
            const names = [...new Set(nameListCodec.toArray(playersCsv).filter((n) => n !== ''))];
            if (names.length === 0) continue;

            const reads = client.multi();
            for (const n of names) {
                const pKey = 'p:' + n;
                reads.hget(pKey, 'stats').hget(pKey, 'exps')
                    .hget(pKey, 'equipment').hget(pKey, 'inventory')
                    .hget(pKey, 'bank');
            }
            const raw = await reads.exec();

            const hasSharedBank = accountBankJson != null;
            const sharedBank = hasSharedBank ? parseItems(accountBankJson) : null;
            let sharedBankChanged = false;

            const writes = []; // { pKey, field, value, original }
            const lines = [];
            // Counted here and only added to `totals` once this account is
            // actually reported/written (not when it's skipped as online).
            const acct = {
                players: 0, statsFixed: 0, gearToInventory: 0,
                gearToBank: 0, gearKept: 0, skippedBadData: 0
            };

            names.forEach((name, idx) => {
                acct.players++;
                const pKey = 'p:' + name;
                const [statsRaw, expsRaw, equipJson, invJson, pBankJson] =
                    raw.slice(idx * 5, idx * 5 + 5);
                const exps = parseInts(expsCodec, expsRaw);
                const stats = parseInts(statsCodec, statsRaw);
                if (!exps || !stats || stats.length !== 6) {
                    acct.skippedBadData++;
                    lines.push('  ' + name + ': skipped (missing/invalid stats or exps)');
                    return;
                }

                const lvl = levelFromExp(exps[0]);
                const notes = [];

                // 1. stats
                const fixed = fixStats(stats, lvl);
                if (fixed) {
                    acct.statsFixed++;
                    notes.push(
                        'stats reset ' + stats.join(',') + ' -> ' + fixed.stats.join(',')
                    );
                    writes.push({ pKey, field: 'stats', value: statsCodec.write(toNamed(STAT_FIELDS, fixed.stats)), original: statsRaw });
                }

                // 2. equipment above the new level
                const equip = reqs ? parseItems(equipJson) : null;
                if (reqs && equip === null) {
                    notes.push('equipment JSON invalid -- left alone');
                }
                if (equip && equip.length > 0) {
                    const inventory = parseItems(invJson);
                    const ownBank = hasSharedBank ? null : parseItems(pBankJson);
                    const bank = hasSharedBank ? sharedBank : ownBank;
                    let equipChanged = false, invChanged = false, ownBankChanged = false;

                    for (const item of [...equip]) {
                        const slot = Number(item[0]);
                        const req = reqs[Number(item[1])];
                        if (!req) continue;
                        const need = slot === weaponSlot ? req.weapon : req.armour;
                        if (!(need > lvl)) continue;

                        const label = req.name + ' (needs ' + need + ')';
                        let dest = null;
                        if (inventory) {
                            const s = takeFreeSlot(inventory, inventorySlots);
                            if (s >= 0) {
                                inventory.push([s, ...item.slice(1)]);
                                invChanged = true;
                                dest = 'inventory slot ' + s;
                                acct.gearToInventory++;
                            }
                        }
                        if (!dest && bank) {
                            const s = takeFreeSlot(bank, bankSlots);
                            if (s >= 0) {
                                bank.push([s, ...item.slice(1)]);
                                if (hasSharedBank) sharedBankChanged = true;
                                else ownBankChanged = true;
                                dest = 'bank slot ' + s;
                                acct.gearToBank++;
                            }
                        }
                        if (dest) {
                            equip.splice(equip.indexOf(item), 1);
                            equipChanged = true;
                            notes.push('unequipped ' + label + ' -> ' + dest);
                        } else {
                            acct.gearKept++;
                            notes.push('KEPT ' + label + ' equipped -- inventory and bank full');
                        }
                    }

                    if (equipChanged) writes.push({ pKey, field: 'equipment', value: itemsCodec.fromRows(equip), original: equipJson });
                    if (invChanged) writes.push({ pKey, field: 'inventory', value: itemsCodec.fromRows(inventory), original: invJson });
                    if (ownBankChanged) writes.push({ pKey, field: 'bank', value: itemsCodec.fromRows(ownBank), original: pBankJson });
                }

                if (notes.length > 0) {
                    lines.push('  ' + name + ' (level ' + lvl + '): ' + notes.join('; '));
                }
            });

            if (sharedBankChanged) {
                writes.push({ pKey: uKey, field: 'bank', value: itemsCodec.fromRows(sharedBank), original: accountBankJson });
            }

            const merge = (keys) => {
                for (const k of keys) totals[k] += acct[k];
            };

            if (writes.length === 0) {
                merge(['players', 'skippedBadData', 'gearKept']);
                for (const l of lines) if (/KEPT|skipped|invalid/.test(l)) console.info(LOG + ': ' + username + ' -- ' + l.trim());
                continue;
            }

            if (isOnline(username)) {
                totals.players += acct.players;
                totals.skippedOnline++;
                console.info(LOG + ': ' + username + ' is online -- skipped (run again once they log out).');
                continue;
            }

            merge(Object.keys(acct));
            console.info(LOG + ': ' + username + (apply ? '' : ' (dry run)'));
            for (const l of lines) console.info(l);

            if (!apply) continue;

            // Backup + writes in one MULTI. Backup is per key, original
            // values only. FIX: it used to keep the very first copy
            // forever, so "undo" restored the state from before the FIRST
            // run ever -- wiping everything gained since. A run that changes
            // anything now starts a new backup, so undo means "undo the last
            // run", as the console says -- unless the last run didn't finish
            // (BACKUP_OPEN_KEY): then this run is completing it and adds to
            // its backup. HSETNX keeps the first (original) copy of a key.
            if (!backupStarted) {
                backupStarted = true;
                if (!(await client.get(BACKUP_OPEN_KEY))) {
                    await client
                        .multi()
                        .del(BACKUP_KEY)
                        .set(BACKUP_TIME_KEY, String(Date.now()))
                        .set(BACKUP_OPEN_KEY, '1')
                        .exec();
                }
            }
            const backups = {};
            for (const w of writes) {
                backups[w.pKey] = backups[w.pKey] || {};
                backups[w.pKey][w.field] = w.original === undefined ? null : w.original;
            }
            const m = client.multi();
            for (const key of Object.keys(backups)) {
                m.hsetnx(BACKUP_KEY, key, JSON.stringify(backups[key]));
            }
            for (const w of writes) m.hset(w.pKey, w.field, w.value);
            await m.exec();
        } catch (e) {
            totals.errors++;
            console.error(LOG + ': ' + uKey + ' failed: ' + (e && e.message ? e.message : JSON.stringify(e)));
        }
    }

    // Only record the curve as migrated once every account was handled.
    if (apply && totals.errors === 0 && totals.skippedOnline === 0) {
        await client.multi().set(CURVE_KEY, JSON.stringify(Types.expForLevel)).del(BACKUP_OPEN_KEY).exec();
    }
    return totals;
}

function printTotals(mode, t) {
    console.info(
        LOG + ': ' + (mode === 'run' ? 'DONE' : 'DRY RUN (nothing written)') +
            ' -- ' + t.players + ' character(s) on ' + t.accounts + ' account(s) checked. ' +
            'Stat points reset: ' + t.statsFixed + '. ' +
            'Over-level gear moved: ' + t.gearToInventory + ' to inventory, ' +
            t.gearToBank + ' to bank, ' + t.gearKept + ' kept (no space). ' +
            'Skipped: ' + t.skippedOnline + ' online account(s), ' +
            t.skippedBadData + ' character(s) with bad data. Errors: ' + t.errors + '.'
    );
    if (mode === 'run' && t.errors > 0) {
        console.info(LOG + ': some accounts failed -- fix the cause and run "xplevels run" again (stat points are reset again for everyone).');
    }
    if (mode !== 'run' && (t.statsFixed > 0 || t.gearToInventory + t.gearToBank + t.gearKept > 0)) {
        console.info(LOG + ': type "xplevels run" to apply.');
    }
}

// --------------------------------------------------- public entry points

async function curveStatus() {
    const saved = await client.get(CURVE_KEY);
    const now = JSON.stringify(Types.expForLevel);
    if (!saved) return 'no previous xplevels run recorded';
    return saved === now
        ? 'current XP curve matches the last migrated curve'
        : 'XP curve has CHANGED since the last migration';
}

// callback(err, totals)
function migrateXpLevels(mode, isOnline, callback) {
    const online = typeof isOnline === 'function' ? isOnline : () => false;
    (async () => {
        console.info(LOG + ': ' + (await curveStatus()) + '.');
        const totals = await runXpLevelPass(mode, online);
        printTotals(mode, totals);
        return totals;
    })().then(
        (t) => callback && callback(t.errors > 0 ? new Error('xplevels had errors') : null, t),
        (e) => {
            console.error(LOG + ': aborted: ' + (e && e.message ? e.message : JSON.stringify(e)));
            if (callback) callback(e);
        }
    );
}

// Restores every value saved in the backup hash, then deletes it.
// callback(err, restoredKeyCount)
function undoXpLevels(isOnline, callback) {
    const online = typeof isOnline === 'function' ? isOnline : () => false;
    (async () => {
        const backup = await client.hgetall(BACKUP_KEY);
        const takenAt = parseInt(await client.get(BACKUP_TIME_KEY), 10);
        if (backup && takenAt > 0) {
            console.info(
                LOG + ': restoring the backup taken ' + new Date(takenAt).toISOString() +
                    ' (before the last xplevels run).'
            );
        }
        const keys = backup ? Object.keys(backup) : [];
        if (keys.length === 0) {
            console.info(LOG + ': no backup found, nothing to undo.');
            return 0;
        }

        // Map p:<name> -> owning username, to skip online accounts.
        const owner = {};
        for (const uKey of await client.scanKeys('u:*')) {
            const csv = await client.hget(uKey, 'players');
            if (typeof csv === 'string') {
                for (const n of nameListCodec.toArray(csv)) if (n) owner['p:' + n] = uKey.slice(2);
            }
        }

        let restored = 0;
        const leftOver = [];
        for (const key of keys) {
            const user = key.startsWith('u:') ? key.slice(2) : owner[key];
            if (user && online(user)) {
                leftOver.push(key);
                continue;
            }
            let fields;
            try {
                fields = JSON.parse(backup[key]);
            } catch (e) {
                console.error(LOG + ': backup for ' + key + ' is invalid, left in place.');
                leftOver.push(key);
                continue;
            }
            const m = client.multi();
            for (const [field, value] of Object.entries(fields)) {
                if (value === null) m.hdel(key, field);
                else m.hset(key, field, value);
            }
            m.hdel(BACKUP_KEY, key);
            await m.exec();
            restored++;
            console.info(LOG + ': restored ' + key + ' (' + Object.keys(fields).join(', ') + ')');
        }
        if (leftOver.length > 0) {
            console.info(LOG + ': ' + leftOver.length + ' key(s) not restored (online or invalid): ' + leftOver.join(', '));
        } else {
            await client.del(CURVE_KEY, BACKUP_TIME_KEY, BACKUP_OPEN_KEY);
        }
        console.info(LOG + ': undo complete -- restored ' + restored + ' key(s).');
        return restored;
    })().then(
        (n) => callback && callback(null, n),
        (e) => {
            console.error(LOG + ': undo aborted: ' + (e && e.message ? e.message : JSON.stringify(e)));
            if (callback) callback(e);
        }
    );
}

async function clearXpLevelsBackup(callback) {
    const [err, n] = await to(client.del(BACKUP_KEY, BACKUP_TIME_KEY, BACKUP_OPEN_KEY));
    if (!err) console.info(LOG + ': backup ' + (n ? 'deleted.' : 'was already empty.'));
    if (callback) callback(err || null);
}

// The once-at-startup switch (see xplevels.js xpLevelsOnStartup()).
const STARTUP_KEY = 'migrations:xplevels_on_startup';

// callback(err, value) -- value is the raw key: null, 'true' or 'false'.
function getXpLevelsStartup(callback) {
    to(client.get(STARTUP_KEY)).then(([e, r]) => callback(e, r));
}

async function setXpLevelsStartup(enabled, callback) {
    const [err] = await to(client.set(STARTUP_KEY, enabled ? 'true' : 'false'));
    callback && callback(err || null);
}

export const xpLevelMigrationMethods = {
    getXpLevelsStartup,
    setXpLevelsStartup,
    migrateXpLevels,
    undoXpLevels,
    clearXpLevelsBackup
};

// RUNS ONCE AT STARTUP, RE-ARMABLE -- the "xplevels run" migration
// (xplevels.js) for after the XP-per-level table in
// shared/js/gametypes.js changes: resets every character's stat points for
// their new level and unequips gear they no longer have the level for.
// Armed by the Redis key below: missing or "true" -> run, then it's set to
// "false" so it runs only once. To run it again at the next start:
//     redis-cli SET migrations:xplevels_on_startup true
// (or "xplevels startup on" in the userserver console). Called from
// migrationReady (redis.js), after migrateInventorySize() since both write
// inventory/bank, and before any gameserver can connect -- so no one is
// online to save old stats back. A failed run leaves the key as it was, so
// it is retried at the next start. `callback(err)`.
export async function xpLevelsOnStartup(callback) {
    const key = 'migrations:xplevels_on_startup';
    const [err, value] = await to(client.get(key));
    if (err) {
        console.error('xpLevelsOnStartup: flag read failed: ' + JSON.stringify(err));
        if (callback) callback(err);
        return;
    }
    if (value === 'false') {
        console.info(key + ' is false: xplevels migration skipped.');
        if (callback) callback(null);
        return;
    }
    console.info(
        key + ' is ' + (value === null ? 'not set' : value) +
            ': running "xplevels run" (once).'
    );
    xpLevelMigrationMethods.migrateXpLevels('run', () => false, async err2 => {
        // Only disarm it if every account was migrated, so a failure
        // is retried at the next start.
        if (err2) {
            if (callback) callback(err2);
            return;
        }
        const [err3] = await to(client.set(key, 'false'));
        if (callback) callback(err3 || null);
    });
}
