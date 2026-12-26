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

// Gold field migrations: per-character gold -> gold_0/gold_1, gold_1 ->
// account-level, gold_1 -> bank_gold. Startup; safe to re-run.

import { nameListCodec } from '../../storageformat.js';
import { client, playerGoldMax, forEachLimit, parallel } from './deps.js';

// Splits every character's single "gold" field into gold_0 (their own) and
// gold_1 (the bank's). Runs at every startup, before gameservers can connect.
// Characters that already have gold_0/gold_1 are left untouched.
//
// migrateGold1ToUser() follows once every character is done, as it adds up
// their gold_1. `callback(err)` fires when both have finished (err is null on
// success).
export function migrateGoldFields(callback) {
    client.scanKeys('p:*', (err, keys) => {
        if (err) {
            if (callback) callback(err);
            return;
        }

        if (keys.length === 0) {
            console.info(
                'migrateGoldFields: no players found, nothing to migrate.'
            );
            migrateGold1ToUser(callback);
            return;
        }

        let migratedCount = 0;
        let firstError = null;

        forEachLimit(keys, (pKey, next) => {
            client
                .multi()
                .hget(pKey, 'gold')
                .hget(pKey, 'gold_0')
                .hget(pKey, 'gold_1')
                .exec((err2, raw) => {
                    if (err2) {
                        console.error(
                            'migrateGoldFields: read failed for ' + pKey + ': ' + JSON.stringify(err2)
                        );
                        firstError = firstError || err2;
                        return next();
                    }

                    const [legacyGold, gold0] = raw;

                    // gold_0 is the "already split" signal: this function writes it
                    // together with gold_1, and every normal player save sets it.
                    // (gold_1 is not checked: migrateGold1ToUser() deletes it once
                    // combined into the account.) Without this skip every restart
                    // overwrote real gold with 0.
                    if (gold0 != null) return next();

                    const legacyParts =
                        typeof legacyGold === 'string' ? legacyGold.split(',') : [];
                    const newGold0 = parseInt(legacyParts[0], 10) || 0;
                    const newGold1 = parseInt(legacyParts[1], 10) || 0;

                    client
                        .multi()
                        .hset(pKey, 'gold_0', newGold0)
                        .hset(pKey, 'gold_1', newGold1)
                        .hdel(pKey, 'gold')
                        .exec((err3) => {
                            if (err3) {
                                console.error(
                                    'migrateGoldFields: write failed for ' + pKey + ': ' + JSON.stringify(err3)
                                );
                                firstError = firstError || err3;
                                return next();
                            }
                            migratedCount++;
                            next();
                        });
                });
        }, (pKey, e) => {
            console.error('migrateGoldFields: ' + pKey + ' failed: ' + ((e && e.stack) || e));
            firstError = firstError || e;
        }, () => {
            console.info(
                'migrateGoldFields: complete -- migrated ' +
                    migratedCount +
                    ' of ' +
                    keys.length +
                    ' player(s).'
            );
            // Per-character gold_0/gold_1 now exist for every player -- safe to
            // combine gold_1 per account.
            migrateGold1ToUser((err4) => {
                if (callback) callback(firstError || err4);
            });
        });
    });
}

// Adds up the gold_1 of every account's characters into one shared balance
// (u:<username> "gold_1"), and deletes the characters' own fields. Runs at
// every startup, from the end of migrateGoldFields(). An account that already
// has the field is left untouched, so it is safe to re-run.
//
// A total above playerGoldMax is capped there, with a warning in the log: the
// rest is lost, but no save of a higher value would be accepted.
//
// `callback(err)` fires once every user has been checked (err is null on
// success).
export function migrateGold1ToUser(callback) {
    client.scanKeys('u:*', (err, userKeys) => {
        if (err) {
            if (callback) callback(err);
            return;
        }

        if (userKeys.length === 0) {
            console.info(
                'migrateGold1ToUser: no users found, nothing to migrate.'
            );
            if (callback) callback(null);
            return;
        }

        let migratedCount = 0;
        let clampedCount = 0;
        let firstError = null;

        forEachLimit(userKeys, (uKey, next) => {
            client
                .multi()
                .hget(uKey, 'gold_1')
                .hget(uKey, 'players')
                .hget(uKey, 'bank_gold')
                .exec((err2, raw) => {
                    if (err2) {
                        console.error(
                            'migrateGold1ToUser: read failed for ' + uKey + ': ' + JSON.stringify(err2)
                        );
                        firstError = firstError || err2;
                        return next();
                    }

                    const [existingGold1, playersCsv, existingBankGold] = raw;

                    // Already combined (gold_1) or already renamed (bank_gold).
                    if (existingGold1 != null || existingBankGold != null) return next();

                    // Each name once: a name listed twice would count that
                    // character twice (duplicated items/gold).
                    const playerNames = [...new Set(nameListCodec.toArray(playersCsv))];

                    if (playerNames.length === 0) {
                        return client.hset(uKey, 'gold_1', 0, (err3) => {
                            if (err3) {
                                console.error(
                                    'migrateGold1ToUser: write failed for ' + uKey + ': ' + JSON.stringify(err3)
                                );
                                firstError = firstError || err3;
                                return next();
                            }
                            migratedCount++;
                            console.debug(
                                'migrateGold1ToUser: [debug] migrated ' +
                                    uKey +
                                    ' -- no characters yet, seeded zero shared gold_1.'
                            );
                            return next();
                        });
                    }

                    parallel(
                        playerNames,
                        (playerName, cb) => client.hget('p:' + playerName, 'gold_1', cb),
                        (reads) => {
                            // A failed read would otherwise count that character's gold as 0
                            // and then delete it below -- leave the account for the next
                            // startup instead.
                            const failed = reads.findIndex(([e]) => e);
                            if (failed !== -1) {
                                console.error(
                                    'migrateGold1ToUser: read failed for p:' +
                                        playerNames[failed] +
                                        ': ' +
                                        JSON.stringify(reads[failed][0]) +
                                        ' -- left ' +
                                        uKey +
                                        ' unmigrated.'
                                );
                                firstError = firstError || reads[failed][0];
                                return next();
                            }

                            let total = 0;
                            for (const [, value] of reads) total += parseInt(value, 10) || 0;

                            if (total > playerGoldMax) {
                                console.warn(
                                    'migrateGold1ToUser: ' +
                                        uKey +
                                        ' has a combined gold_1 total of ' +
                                        total +
                                        ' across ' +
                                        playerNames.length +
                                        ' character(s), more than the ' +
                                        playerGoldMax +
                                        ' cap -- clamping to ' +
                                        playerGoldMax +
                                        ' and combining anyway. This account permanently loses ' +
                                        (total - playerGoldMax) +
                                        ' gold.'
                                );
                                clampedCount++;
                                total = Math.min(total, playerGoldMax);
                            }

                            client.hset(uKey, 'gold_1', total, (err4) => {
                                if (err4) {
                                    console.error(
                                        'migrateGold1ToUser: write failed for ' + uKey + ': ' + JSON.stringify(err4)
                                    );
                                    firstError = firstError || err4;
                                    return next();
                                }

                                migratedCount++;
                                console.debug(
                                    'migrateGold1ToUser: [debug] migrated ' +
                                        uKey +
                                        ' -- combined ' +
                                        total +
                                        ' gold across ' +
                                        playerNames.length +
                                        ' character(s): [' +
                                        playerNames.join(', ') +
                                        '].'
                                );

                                // Cleanup: the per-character gold_1 values now live in the
                                // account's field.
                                parallel(playerNames, (playerName, cb) => {
                                    client.hdel('p:' + playerName, 'gold_1', (err5) => {
                                        if (err5) {
                                            console.warn(
                                                'migrateGold1ToUser: failed to delete stale p:' +
                                                    playerName +
                                                    ' gold_1 field: ' +
                                                    JSON.stringify(err5)
                                            );
                                        }
                                        cb();
                                    });
                                }, () => {
                                    next();
                                });
                            });
                        }
                    );
                });
        }, (uKey, e) => {
            console.error('migrateGold1ToUser: ' + uKey + ' failed: ' + ((e && e.stack) || e));
            firstError = firstError || e;
        }, () => {
            console.info(
                'migrateGold1ToUser: complete -- combined ' +
                    migratedCount +
                    ' of ' +
                    userKeys.length +
                    ' user(s) (' +
                    clampedCount +
                    ' clamped down to the ' +
                    playerGoldMax +
                    ' cap).'
            );
            renameGold1ToBankGold((err6) => {
                if (callback) callback(firstError || err6);
            });
        });
    });
}

// Renames the account's "gold_1" field (u:<username>) to "bank_gold", the name
// the rest of the code uses. Must run strictly after migrateGold1ToUser(),
// which writes the "gold_1" this renames: together they would race over the
// same account.
//
// Runs at every startup. An account with no "gold_1" left is untouched, so it
// is safe to re-run. `callback(err)` fires once every user has been checked
// (err is null on success).
export function renameGold1ToBankGold(callback) {
    client.scanKeys('u:*', (err, userKeys) => {
        if (err) {
            if (callback) callback(err);
            return;
        }

        if (userKeys.length === 0) {
            console.info(
                'renameGold1ToBankGold: no users found, nothing to rename.'
            );
            if (callback) callback(null);
            return;
        }

        let renamedCount = 0;
        let firstError = null;

        forEachLimit(userKeys, (uKey, next) => {
            client
                .multi()
                .hget(uKey, 'gold_1')
                .hget(uKey, 'bank_gold')
                .exec((err2, raw) => {
                    if (err2) {
                        console.error(
                            'renameGold1ToBankGold: read failed for ' + uKey + ': ' + JSON.stringify(err2)
                        );
                        firstError = firstError || err2;
                        return next();
                    }

                    const [gold1, existingBankGold] = raw;

                    if (gold1 == null) return next();

                    if (existingBankGold != null) {
                        console.warn(
                            'renameGold1ToBankGold: ' +
                                uKey +
                                ' has both a "gold_1" (' +
                                gold1 +
                                ') and an existing "bank_gold" (' +
                                existingBankGold +
                                ') -- overwriting "bank_gold" with "gold_1" ' +
                                'and deleting "gold_1".'
                        );
                    }

                    client
                        .multi()
                        .hset(uKey, 'bank_gold', gold1)
                        .hdel(uKey, 'gold_1')
                        .exec((err3) => {
                            if (err3) {
                                console.error(
                                    'renameGold1ToBankGold: write failed for ' + uKey + ': ' + JSON.stringify(err3)
                                );
                                firstError = firstError || err3;
                                return next();
                            }
                            renamedCount++;
                            next();
                        });
                });
        }, (uKey, e) => {
            console.error('renameGold1ToBankGold: ' + uKey + ' failed: ' + ((e && e.stack) || e));
            firstError = firstError || e;
        }, () => {
            console.info(
                'renameGold1ToBankGold: complete -- renamed ' +
                    renamedCount +
                    ' of ' +
                    userKeys.length +
                    ' user(s).'
            );
            if (callback) callback(firstError);
        });
    });
}
