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
} from '../../storageformat.js';
import { Utils } from '../../../core/common.js';
import { client, forEachLimit } from './deps.js';

// Converts every account's appearances from "looks2" (comma-joined 32-bit
// decimal chunks) to "looks_b64" (packed bits, base64). Runs at every startup;
// an account that already has "looks_b64", or has neither, is left untouched.
//
// Reads with Utils.LegacyBase64ToBinArray(), quirks and all
// (shared/js/utils.js): it is what has always read this field, so players keep
// exactly the looks they see. Don't correct it.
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

        let migratedCount = 0;
        let firstError = null;

        forEachLimit(userKeys, (uKey, next) => {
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
                        return next();
                    }

                    const [looks2, looksB64Field, appearances] = raw;
                    const existingLooksB64 =
                        looksB64Field != null ? looksB64Field : appearances;

                    if (looks2 == null) {
                        // Nothing to convert -- already migrated (no
                        // "looks2" left), or a brand-new/never-saved account
                        // with no appearance data at all yet.
                        return next();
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
                        const bits = Utils.LegacyBase64ToBinArray(looks2);
                        looksB64 = Utils.BinArrayToBase64(bits);
                    } catch (decodeErr) {
                        console.error(
                            'migrateLooksToBase64: failed to decode "looks2" for ' +
                                uKey +
                                ', leaving it unmigrated: ' +
                                decodeErr.message
                        );
                        firstError = firstError || decodeErr;
                        return next();
                    }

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
                                return next();
                            }

                            migratedCount++;
                            next();
                        });
                });
        }, (uKey, e) => {
            console.error('migrateLooksToBase64: ' + uKey + ' failed: ' + ((e && e.stack) || e));
            firstError = firstError || e;
        }, () => {
            console.info(
                'migrateLooksToBase64: complete -- migrated ' +
                    migratedCount +
                    ' of ' +
                    userKeys.length +
                    ' user(s).'
            );
            if (callback) callback(firstError);
        });
    });
}

// Run by hand, with the "fixlegacylooks" console command (console/commands.js):
// for accounts with a "looks" field, whose format nothing can read, or a
// "looks2" that migrateLooksToBase64() left behind.
//
// Deletes both fields. An account without "looks_b64" gets the appearances of a
// new account (createAccount(), database/databaselogic.js); one that has it
// keeps it. Accounts with neither old field are skipped, so it is safe to
// re-run.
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

        let resetCount = 0;
        let cleanedCount = 0;
        let firstError = null;

        forEachLimit(userKeys, (uKey, next) => {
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
                        return next();
                    }

                    const [legacyLooks, looks2, looksB64, appearances] = raw;

                    // Nothing to do: neither legacy field present.
                    if (legacyLooks == null && looks2 == null) {
                        return next();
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
                    // No looks: the gameserver adds the starter looks at login.
                    if (needsDefault) {
                        multi.hset(uKey, appearancesField, appearancesCodec.encode(''));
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
                            return next();
                        }

                        if (needsDefault) {
                            resetCount++;
                        } else {
                            cleanedCount++;
                        }
                        next();
                    });
                });
        }, (uKey, e) => {
            console.error('resetLegacyLooksToDefault: ' + uKey + ' failed: ' + ((e && e.stack) || e));
            firstError = firstError || e;
        }, () => {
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
        });
    });
}
