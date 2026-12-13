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

import { nameListCodec, itemsCodec } from '../storageformat.js';
import { client } from './deps.js';

// Bank capacity -- matches userserver/js/format.js's getItemSlots(1) (type
// 1 = bank -> 96 slots). Duplicated here rather than imported since this
// file already duplicates small cross-cutting constants like this rather
// than reaching into format.js's validation layer (which is a different
// concern -- payload shape/range checking -- from this file's plain Redis
// reads/writes). Used by migrateBankToUser() below to decide whether an
// account's combined per-character bank items fit in one shared bank at
// the same size the gameserver/format.js already enforce per character.
// Moved here from redis.js along with migrateBankToUser() -- its only
// caller -- rather than left behind and threaded through initMigrations()
// like playerGoldMax, since nothing in redis.js needs it once
// migrateBankToUser() is gone from that file.
export const bankSlots = 96;

// REFACTOR: this file used to also have a migrateOfflineGold() migration
// here, run once at startup right after migrateGoldFields(), sweeping any
// pre-existing "goldoffline" balance into the shared account-level
// gold_1. Removed along with addGoldOffline()/transferOfflineGold() --
// offline gold's destination is a player's own gold_0, not gold_1, and
// "goldoffline" now gets read, atomically cleared, and folded into gold_0
// (DatabaseLogic.loadPlayerInfo(), database/databaselogic.js, using the raw value
// loadPlayerInfo() above hands back) for any player the moment they next
// load, migrated account or not, so there's no leftover balance a
// separate startup sweep still needs to catch, and no gold_1-shaped
// migration left to write.


// One-time (idempotent, re-run-safe) migration: consolidates every user's
// existing per-character bank contents (p:<playerName> "bank" field, one
// per character) into the new shared account-level bank (u:<username>
// "bank" field) -- see the REFACTOR comment on loadItems() and the
// comment on loadUserBank()/saveUserBank() above for why bank moved to
// the account level. Runs automatically at every startup (see
// migrationReady in the constructor, same "blocking, before accepting
// connections" pattern as migrateGoldFields()), and is safe to run
// repeatedly: any user that already has a "bank" field is left
// untouched, so accounts already migrated on a previous startup (or
// created fresh straight into the new scheme) are skipped.
//
// Merge strategy (an explicit product decision, not a default picked
// here): every character's bank items are combined into the one shared
// bank, in the order the characters appear in the user's "players" list
// (i.e. creation order). Re-slotting (each item's slot renumbered
// sequentially starting from 0) only happens when there are 2 or more
// characters -- that's the only case where it's actually needed, since
// each character independently used its own 0..(bankSlots-1) slot
// numbering, so simply concatenating raw items from more than one
// character would collide multiple characters' items onto the same slot
// number. A single-character account has no such collision risk (that
// character's own slot numbering is already valid and collision-free),
// so its items are carried over with their existing slots untouched.
//
// FIX: this used to merge unconditionally and drop (with a log) any
// items beyond the bankSlots (96) cap -- silently discarding a player's
// items on a routine startup migration is a real data-loss risk. Instead,
// the combined item count across every character is checked against
// bankSlots *before* anything is merged: if it doesn't fit, this
// account's migration is aborted outright (nothing is written, "bank"
// stays unset) rather than truncated. loadUserBank()/saveUserBank()
// above both fall back to each character's own pre-existing
// p:<playerName> "bank" field whenever the account has no merged "bank"
// field, so an aborted account keeps working exactly as it did before
// this refactor -- it just doesn't get the shared-across-characters
// bank until it no longer needs the fallback. Since the "already
// migrated" skip check above is the "bank" field's presence, an aborted
// account is retried automatically on every subsequent startup, so one
// that later drops enough items to fit gets merged on a future restart
// with no manual intervention.
//
// Cleanup: once a merge actually succeeds for an account, every merged
// character's now-redundant p:<playerName> "bank" field is deleted (see
// mergeAndWrite() below) -- there's no fallback reason left to keep it
// once the shared "bank" field exists. An aborted account's
// per-character "bank" fields are deliberately left alone, since those
// are still the active data for that account.
//
// Uses the same scanKeys(...) helper as removeOldValues()/
// insertMissingPlayerKeys()/migrateGoldFields() above -- this one is
// heavier still (one extra read per character, not just per user), so
// avoiding a single blocking KEYS call matters even more here.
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

        let remaining = userKeys.length;
        let migratedCount = 0;
        let abortedCount = 0;
        let firstError = null;

        const checkDone = () => {
            remaining--;
            if (remaining === 0) {
                console.info(
                    'migrateBankToUser: complete -- migrated ' +
                        migratedCount +
                        ' of ' +
                        userKeys.length +
                        ' user(s), ' +
                        abortedCount +
                        ' left on the legacy per-character bank (too many combined items to fit one shared bank).'
                );
                if (callback) callback(firstError);
            }
        };

        for (const uKey of userKeys) {
            client
                .multi()
                .hget(uKey, 'bank')
                .hget(uKey, 'players')
                .exec((err, raw) => {
                    if (err) {
                        console.error(
                            'migrateBankToUser: read failed for ' +
                                uKey +
                                ': ' +
                                JSON.stringify(err)
                        );
                        firstError = firstError || err;
                        checkDone();
                        return;
                    }

                    const [existingBank, playersCsv] = raw;

                    if (existingBank != null) {
                        // Already on the new field -- nothing to migrate.
                        checkDone();
                        return;
                    }

                    const playerNames = nameListCodec.toArray(playersCsv);

                    if (playerNames.length === 0) {
                        // No characters at all yet -- nothing to merge, just seed an
                        // empty shared bank so this account counts as migrated.
                        client.hset(uKey, 'bank', '[]', (err) => {
                            if (err) {
                                console.error(
                                    'migrateBankToUser: write failed for ' +
                                        uKey +
                                        ': ' +
                                        JSON.stringify(err)
                                );
                                firstError = firstError || err;
                            } else {
                                migratedCount++;
                                console.debug(
                                    'migrateBankToUser: [debug] migrated ' +
                                        uKey +
                                        ' -- no characters yet, seeded empty shared bank.'
                                );
                            }
                            checkDone();
                        });
                        return;
                    }

                    let playersRemaining = playerNames.length;
                    const perPlayerBanks = new Array(playerNames.length);

                    const mergeAndWrite = () => {
                        // Check the combined total *before* merging anything -- see
                        // the FIX comment above migrateBankToUser() for why this
                        // aborts rather than truncates when it doesn't fit.
                        const totalItems = perPlayerBanks.reduce(
                            (sum, items) => sum + items.length,
                            0
                        );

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
                            checkDone();
                            return;
                        }

                        let merged;
                        if (playerNames.length >= 2) {
                            // 2+ characters -- re-slot every item sequentially starting
                            // from 0 across all of them combined. item[0] was that
                            // character's own independent slot index, which would
                            // otherwise collide with an item already placed from an
                            // earlier character in this same merge.
                            merged = [];
                            for (const items of perPlayerBanks) {
                                for (const item of items) {
                                    merged.push([
                                        merged.length,
                                        ...item.slice(1)
                                    ]);
                                }
                            }
                        } else {
                            // Exactly one character -- nothing to collide with, so its
                            // existing slot numbering is carried over unchanged.
                            merged = perPlayerBanks[0].slice();
                        }

                        client.hset(
                            uKey,
                            'bank',
                            itemsCodec.fromRows(merged),
                            (err) => {
                                if (err) {
                                    console.error(
                                        'migrateBankToUser: write failed for ' +
                                            uKey +
                                            ': ' +
                                            JSON.stringify(err)
                                    );
                                    firstError = firstError || err;
                                    checkDone();
                                    return;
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

                                // The shared account-level bank is now the source of truth
                                // for this account -- each character's own p:<playerName>
                                // "bank" field is redundant from here on (loadUserBank()/
                                // saveUserBank() only ever fall back to it when the account
                                // has no "bank" field at all, which is no longer true), so
                                // clean up the stale per-character copies rather than
                                // leaving them behind.
                                let deleteRemaining = playerNames.length;
                                playerNames.forEach((playerName) => {
                                    client.hdel(
                                        'p:' + playerName,
                                        'bank',
                                        (err2) => {
                                            if (err2) {
                                                console.warn(
                                                    'migrateBankToUser: failed to delete stale p:' +
                                                        playerName +
                                                        ' bank field: ' +
                                                        JSON.stringify(err2)
                                                );
                                            }
                                            deleteRemaining--;
                                            if (deleteRemaining === 0) {
                                                checkDone();
                                            }
                                        }
                                    );
                                });
                            }
                        );
                    };

                    playerNames.forEach((playerName, i) => {
                        client.hget(
                            'p:' + playerName,
                            'bank',
                            (err, bankJson) => {
                                if (err) {
                                    console.error(
                                        'migrateBankToUser: read failed for p:' +
                                            playerName +
                                            ': ' +
                                            JSON.stringify(err)
                                    );
                                }

                                let items = itemsCodec.toRows(bankJson);
                                if (items === null) {
                                    console.warn(
                                        'migrateBankToUser: p:' +
                                            playerName +
                                            "'s bank JSON was invalid, treating as empty."
                                    );
                                    items = [];
                                }
                                perPlayerBanks[i] = items;

                                playersRemaining--;
                                if (playersRemaining === 0) {
                                    mergeAndWrite();
                                }
                            }
                        );
                    });
                });
        }
    });
}
