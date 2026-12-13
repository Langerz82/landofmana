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

// Account appearance data: looks2 -> looks_b64 (startup), and the manual
// fixlegacylooks console command.

import {
    appearancesCodec,
    appearancesField,
    legacyLooksField
} from '../storageformat.js';
import { Utils, AppearanceData } from '../../../common.js';
import { client } from './deps.js';

// One-time (idempotent, re-run-safe) migration: converts every user's
// account-level appearance data from the old u:<username> "looks2" field to
// the new "looks_b64" field. Pure re-encode, no value changes: the old
// field held Utils.LegacyBinArrayToBase64()'s comma-joined-32-bit-decimal-
// chunk format (shared/js/utils.js), and every stored string is decoded
// with Utils.LegacyBase64ToBinArray() -- the exact function (bugs and all)
// that has actually been reading this field in production, kept verbatim
// specifically so this migration reproduces it faithfully rather than
// "fixing" it and changing what a player sees (see the comment on
// Utils.LegacyBase64ToBinArray() itself, shared/js/utils.js, for why it's
// deliberately not corrected) -- then immediately re-encoded with
// Utils.BinArrayToBase64(), the new bit-packed-then-base64 codec, and
// written to "looks_b64". Whatever appearance a player currently sees is
// exactly what they'll still see after this runs; only the storage format
// underneath changes (roughly half the string length for the same data).
//
// Runs automatically at every startup (see migrationReady in the
// constructor, alongside migrateGoldFields()/migrateBankToUser()/
// purgeStaleNewQuests()), and is safe to run repeatedly: any user that
// already has a "looks_b64" field -- migrated on a previous startup, or
// created fresh straight into it (database/databaselogic.js's
// createUserValues() seeds new accounts directly with
// Utils.BinArrayToBase64()) -- is left untouched. An account with neither
// field (no character/appearance saved yet) is left alone too: there's
// nothing to convert, and DatabaseLogic.loadPlayerUserInfo()
// (database/databaselogic.js) already fills that gap from the in-memory
// user.looks default the moment such an account's player next saves.
//
// Same scanKeys('u:*', ...) shape as renameGold1ToBankGold()/
// migrateGold1ToUser()/migrateBankToUser() above, and independent of all
// three (a different field entirely) -- see the looksMigration Promise in
// the constructor (redis.js) for how it's chained alongside them rather
// than after any of them.
//
// `callback(err)` fires once every user has been checked (err is null on
// success).
export function migrateLooksToBase64(callback) {
    client.scanKeys('u:*', (err, userKeys) => {
        if (err) {
            if (callback) callback(err);
            return;
        }

        if (userKeys.length === 0) {
            console.info(
                'migrateLooksToBase64: no users found, nothing to migrate.'
            );
            if (callback) callback(null);
            return;
        }

        let remaining = userKeys.length;
        let migratedCount = 0;
        let firstError = null;

        const checkDone = () => {
            remaining--;
            if (remaining === 0) {
                console.info(
                    'migrateLooksToBase64: complete -- migrated ' +
                        migratedCount +
                        ' of ' +
                        userKeys.length +
                        ' user(s).'
                );
                if (callback) callback(firstError);
            }
        };

        for (const uKey of userKeys) {
            client
                .multi()
                .hget(uKey, 'looks2')
                .hget(uKey, 'looks_b64')
                .hget(uKey, appearancesField)
                .exec((err, raw) => {
                    if (err) {
                        console.error(
                            'migrateLooksToBase64: read failed for ' +
                                uKey +
                                ': ' +
                                JSON.stringify(err)
                        );
                        firstError = firstError || err;
                        checkDone();
                        return;
                    }

                    const [looks2, looksB64Field, appearances] = raw;
                    const existingLooksB64 =
                        looksB64Field != null ? looksB64Field : appearances;

                    if (looks2 == null) {
                        // Nothing to convert -- already migrated (no
                        // "looks2" left), or a brand-new/never-saved account
                        // with no appearance data at all yet.
                        checkDone();
                        return;
                    }

                    // Defensive: shouldn't normally happen (an account is
                    // either still on "looks2" or already migrated to
                    // "looks_b64", never both), but if it does, don't
                    // silently discard whichever value loses -- log it so it
                    // can be investigated, then proceed with "looks2" (the
                    // field this migration exists to consume) as the source
                    // of truth, same as renameGold1ToBankGold() above does
                    // for its own equivalent case.
                    if (existingLooksB64 != null) {
                        console.warn(
                            'migrateLooksToBase64: ' +
                                uKey +
                                ' has both a "looks2" and an existing ' +
                                '"looks_b64" -- overwriting "looks_b64" with ' +
                                'the re-encoded "looks2" value and deleting ' +
                                '"looks2".'
                        );
                    }

                    let looksB64;
                    try {
                        const bits = Utils.LegacyBase64ToBinArray(
                            looks2,
                            AppearanceData.Data.length
                        );
                        looksB64 = Utils.BinArrayToBase64(bits);
                    } catch (decodeErr) {
                        console.error(
                            'migrateLooksToBase64: failed to decode "looks2" for ' +
                                uKey +
                                ', leaving it unmigrated: ' +
                                decodeErr.message
                        );
                        firstError = firstError || decodeErr;
                        checkDone();
                        return;
                    }

                    // Written straight to the readable "appearances" field
                    // (storageformat.js), which replaces "looks_b64".
                    client
                        .multi()
                        .hset(uKey, appearancesField, appearancesCodec.encode(looksB64))
                        .hdel(uKey, legacyLooksField)
                        .hdel(uKey, 'looks2')
                        .exec((err2) => {
                            if (err2) {
                                console.error(
                                    'migrateLooksToBase64: write failed for ' +
                                        uKey +
                                        ': ' +
                                        JSON.stringify(err2)
                                );
                                firstError = firstError || err2;
                                checkDone();
                                return;
                            }

                            migratedCount++;
                            checkDone();
                        });
                });
        }
    });
}

// ONE-TIME, MANUAL, ADMIN-TRIGGERED -- unlike every migration above, this is
// NOT wired into migrationReady (redis.js's constructor) and does not run on
// its own at startup. It's invoked explicitly, once, via the userserver
// admin console's "fixlegacylooks" command (see main.js) whenever an
// operator confirms it's actually needed -- same "defined here, deliberately
// not auto-run" shape as replaceSkills() above (which is also mixed into
// migrationMethods but only ever called manually).
//
// Handles accounts stuck on an appearance-data scheme older than
// "looks_b64": a plain u:<username> "looks" field (predating "looks2" too,
// and of unknown/undocumented format -- nothing in this codebase today
// reads or writes it) and/or a "looks2" field (the known
// comma-joined-32-bit-decimal-chunk format migrateLooksToBase64() above
// normally converts). In practice, by the time an operator can reach this
// through the admin console (main.js's "fixlegacylooks" command),
// migrateLooksToBase64() has already run at startup and converted every
// "looks2" it found -- so this exists for the accounts that fall through
// that anyway: ones a prior, narrower version of this function skipped
// because they had "looks2" as well as "looks" (see git history), or any
// other straggler that still has "looks" and/or "looks2" sitting around by
// the time this runs.
//
// Unlike migrateLooksToBase64(), this does NOT try to decode and preserve
// whatever's in "looks"/"looks2" -- "looks" isn't in a format any current
// code understands, and by design this function's job is to unconditionally
// clear out both legacy fields wherever they're found, not cherry-pick which
// one to trust. An account that has either field and no "looks_b64" yet is
// seeded with the same beginner-default appearance
// database/databaselogic.js's createUserValues() gives a brand-new account
// (item indices 0/50/77/151 "on", everything else "off"), encoded through
// the current Utils.BinArrayToBase64() codec, so it ends up in exactly the
// shape a fresh registration would have. An account that already has
// "looks_b64" (so it's already on the current scheme) keeps that value
// untouched -- only the stray "looks"/"looks2" leftovers are deleted from
// it.
//
// Every account with either legacy field, regardless of what else it has,
// gets both "looks" and "looks2" deleted (hdel on a field that isn't
// present is a harmless no-op, so this doesn't need to branch on which of
// the two actually exists).
//
// Safe to run repeatedly: an account with neither legacy field is skipped
// entirely (nothing to clean up), though it's expected to only ever need
// running once.
//
// `callback(err)` fires once every user has been checked (err is null on
// success).
export function resetLegacyLooksToDefault(callback) {
    client.scanKeys('u:*', (err, userKeys) => {
        if (err) {
            if (callback) callback(err);
            return;
        }

        if (userKeys.length === 0) {
            console.info(
                'resetLegacyLooksToDefault: no users found, nothing to reset.'
            );
            if (callback) callback(null);
            return;
        }

        let remaining = userKeys.length;
        let resetCount = 0;
        let cleanedCount = 0;
        let firstError = null;

        const checkDone = () => {
            remaining--;
            if (remaining === 0) {
                console.info(
                    'resetLegacyLooksToDefault: complete -- reset ' +
                        resetCount +
                        ' of ' +
                        userKeys.length +
                        ' user(s) to the default appearance, and cleaned up ' +
                        cleanedCount +
                        ' already-migrated account(s) with a stray legacy field.'
                );
                if (callback) callback(firstError);
            }
        };

        for (const uKey of userKeys) {
            client
                .multi()
                .hget(uKey, 'looks')
                .hget(uKey, 'looks2')
                .hget(uKey, 'looks_b64')
                .hget(uKey, appearancesField)
                .exec((err, raw) => {
                    if (err) {
                        console.error(
                            'resetLegacyLooksToDefault: read failed for ' +
                                uKey +
                                ': ' +
                                JSON.stringify(err)
                        );
                        firstError = firstError || err;
                        checkDone();
                        return;
                    }

                    const [legacyLooks, looks2, looksB64, appearances] = raw;

                    // Nothing to do: neither legacy field present.
                    if (legacyLooks == null && looks2 == null) {
                        checkDone();
                        return;
                    }

                    // Always clear out both legacy fields wherever found
                    // (hdel on an absent field is a no-op) -- see the
                    // function comment above for why this doesn't try to
                    // decode/preserve either one.
                    const multi = client
                        .multi()
                        .hdel(uKey, 'looks')
                        .hdel(uKey, 'looks2');

                    // Only seed a default if this account doesn't already
                    // have a current "looks_b64" value -- an already-current
                    // account just gets its stray legacy field(s) cleaned up,
                    // not its real appearance overwritten.
                    const needsDefault = looksB64 == null && appearances == null;
                    if (needsDefault) {
                        const len = AppearanceData.Data.length;
                        const bits = new Uint8Array(len);
                        bits[0] = 1;
                        bits[50] = 1;
                        bits[77] = 1;
                        bits[151] = 1;
                        multi.hset(
                            uKey,
                            appearancesField,
                            appearancesCodec.encode(Utils.BinArrayToBase64(bits))
                        );
                    }

                    multi.exec((err2) => {
                        if (err2) {
                            console.error(
                                'resetLegacyLooksToDefault: write failed for ' +
                                    uKey +
                                    ': ' +
                                    JSON.stringify(err2)
                            );
                            firstError = firstError || err2;
                            checkDone();
                            return;
                        }

                        if (needsDefault) {
                            resetCount++;
                        } else {
                            cleanedCount++;
                        }
                        checkDone();
                    });
                });
        }
    });
}
