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

// Per-character banks -> one shared account bank. Startup; safe to re-run.

import { nameListCodec, itemsCodec } from '../../storageformat.js';
import { itemSlots } from '../../../../shared/server/protocol/worlduser.js';
import { client, forEachLimit, parallel } from './deps.js';

export const bankSlots = itemSlots(1);


// Combines the banks of every account's characters (p:<playerName> "bank") into
// one shared account bank (u:<username> "bank"). Runs at every startup, before
// gameservers can connect. An account that already has a "bank" field is left
// untouched, so it is safe to re-run.
//
// Items are combined in the order the characters appear in the user's "players"
// list (creation order). With two or more characters they are re-slotted from
// 0, as each character's bank has its own slot numbers; a single character's
// items keep their slots.
//
// Nothing is ever dropped: if an account's items don't all fit in bankSlots, or
// one of its banks can't be read (a Redis error, invalid JSON, entries that
// aren't [slot, kind, ...] rows), nothing is written and its characters keep
// their own banks, which loadUserBank()/saveUserBank() use as long as there is
// no shared one. Such an account is tried again at every startup. A read error
// also fails the startup migration.
//
// Once an account is merged, its characters' own "bank" fields are deleted.
//
// `callback(err)` fires once every user has been checked (err is null on
// success).
export function migrateBankToUser(callback) {
    client.scanKeys('u:*', (err, userKeys) => {
        if (err) {
            if (callback) callback(err);
            return;
        }

        if (userKeys.length === 0) {
            console.info(
                'migrateBankToUser: no users found, nothing to migrate.'
            );
            if (callback) callback(null);
            return;
        }

        let migratedCount = 0;
        let abortedCount = 0;
        let firstError = null;

        forEachLimit(userKeys, (uKey, next) => {
            client
                .multi()
                .hget(uKey, 'bank')
                .hget(uKey, 'players')
                .exec((err2, raw) => {
                    if (err2) {
                        console.error(
                            'migrateBankToUser: read failed for ' + uKey + ': ' + JSON.stringify(err2)
                        );
                        firstError = firstError || err2;
                        return next();
                    }

                    const [existingBank, playersCsv] = raw;

                    // Already migrated (or created straight into the shared bank).
                    if (existingBank != null) return next();

                    // Each name once: a name listed twice would count that
                    // character twice (duplicated items/gold).
                    const playerNames = [...new Set(nameListCodec.toArray(playersCsv))];

                    if (playerNames.length === 0) {
                        return client.hset(uKey, 'bank', '[]', (err3) => {
                            if (err3) {
                                console.error(
                                    'migrateBankToUser: write failed for ' + uKey + ': ' + JSON.stringify(err3)
                                );
                                firstError = firstError || err3;
                                return next();
                            }
                            migratedCount++;
                            console.debug(
                                'migrateBankToUser: [debug] migrated ' +
                                    uKey +
                                    ' -- no characters yet, seeded empty shared bank.'
                            );
                            return next();
                        });
                    }

                    parallel(
                        playerNames,
                        (playerName, cb) => client.hget('p:' + playerName, 'bank', cb),
                        (reads) => {
                            const perPlayerBanks = [];
                            for (let i = 0; i < playerNames.length; i++) {
                                const [err4, bankJson] = reads[i];
                                if (err4) {
                                    console.error(
                                        'migrateBankToUser: read failed for p:' +
                                            playerNames[i] +
                                            ': ' +
                                            JSON.stringify(err4) +
                                            ' -- left ' +
                                            uKey +
                                            ' on its per-character banks.'
                                    );
                                    firstError = firstError || err4;
                                    return next();
                                }
                                const items = itemsCodec.toRows(bankJson);
                                if (items === null || !items.every((it) => Array.isArray(it))) {
                                    console.warn(
                                        'migrateBankToUser: p:' +
                                            playerNames[i] +
                                            "'s bank isn't a list of item rows (" +
                                            JSON.stringify(String(bankJson).slice(0, 80)) +
                                            ') -- left ' +
                                            uKey +
                                            ' on its per-character banks so nothing is lost.'
                                    );
                                    abortedCount++;
                                    return next();
                                }
                                perPlayerBanks.push(items);
                            }

                            const totalItems = perPlayerBanks.reduce((sum, items) => sum + items.length, 0);

                            if (totalItems > bankSlots) {
                                console.warn(
                                    'migrateBankToUser: ' +
                                        uKey +
                                        ' has ' +
                                        totalItems +
                                        ' combined bank item(s) across ' +
                                        playerNames.length +
                                        ' character(s), more than the ' +
                                        bankSlots +
                                        '-slot shared ' +
                                        'bank can hold -- leaving this account on its existing ' +
                                        'per-character bank storage instead of merging.'
                                );
                                abortedCount++;
                                return next();
                            }

                            let merged;
                            if (playerNames.length >= 2) {
                                // Each character numbered its own slots from 0, so re-slot
                                // everything sequentially.
                                merged = [];
                                for (const items of perPlayerBanks) {
                                    for (const item of items) {
                                        merged.push([merged.length, ...item.slice(1)]);
                                    }
                                }
                            } else {
                                merged = perPlayerBanks[0].slice();
                            }

                            client.hset(uKey, 'bank', itemsCodec.fromRows(merged), (err5) => {
                                if (err5) {
                                    console.error(
                                        'migrateBankToUser: write failed for ' + uKey + ': ' + JSON.stringify(err5)
                                    );
                                    firstError = firstError || err5;
                                    return next();
                                }

                                migratedCount++;
                                console.debug(
                                    'migrateBankToUser: [debug] migrated ' +
                                        uKey +
                                        ' -- merged ' +
                                        merged.length +
                                        ' item(s) across ' +
                                        playerNames.length +
                                        ' character(s): [' +
                                        playerNames.join(', ') +
                                        '].'
                                );

                                // Cleanup: the shared bank now holds these items.
                                parallel(playerNames, (playerName, cb) => {
                                    client.hdel('p:' + playerName, 'bank', (err6) => {
                                        if (err6) {
                                            console.warn(
                                                'migrateBankToUser: failed to delete stale p:' +
                                                    playerName +
                                                    ' bank field: ' +
                                                    JSON.stringify(err6)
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
            console.error('migrateBankToUser: ' + uKey + ' failed: ' + ((e && e.stack) || e));
            firstError = firstError || e;
        }, () => {
            console.info(
                'migrateBankToUser: complete -- migrated ' +
                    migratedCount +
                    ' of ' +
                    userKeys.length +
                    ' user(s), ' +
                    abortedCount +
                    ' left on the legacy per-character bank (too many combined items, or a bank that could not be read).'
            );
            if (callback) callback(firstError);
        });
    });
}
