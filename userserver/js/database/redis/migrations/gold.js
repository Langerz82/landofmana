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

// Runs once at every server startup -- kicked off unconditionally from
// the constructor above (see migrationReady there), which app/bootstrap.js awaits
// before it opens itself up to new connections (see migrationComplete in
// app/bootstrap.js). Does the legacy "gold" -> gold_0/gold_1 split for every
// player in one pass, rather than leaving it to whichever player happened
// to log in next. Uses the same scanKeys('p:*', ...) helper as
// removeOldValues()/insertMissingPlayerKeys() above (see its FIX comment
// for why this is SCAN-based rather than a single blocking KEYS call).
//
// `callback(err)` fires once every player key has been checked (err is
// null on success) AND every account's gold_1 combine pass
// (migrateGold1ToUser() below) has also finished -- this runs the legacy
// "gold" -> gold_0/gold_1 per-character split first, then chains straight
// into migrateGold1ToUser() once every player is done, since that second
// pass needs every character's gold_1 to already exist before it can sum
// them per account. Players that already have gold_0/gold_1 -- either
// already migrated on a previous startup, or created fresh straight into
// the new format -- are left untouched by this first pass.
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

// One-time (idempotent, re-run-safe) migration: combines every user's
// characters' individual gold_1 values (already guaranteed to exist by
// the per-character pass above) into one shared account-level gold_1
// (u:<username> "gold_1" field) -- mirrors migrateBankToUser()'s
// account-level bank field, for the same reason: an account's characters
// now share one gold_1 pool instead of each holding their own. Chained
// automatically from the end of migrateGoldFields() above (see there),
// every startup, and is safe to run repeatedly: any user that already has
// a "gold_1" field is left untouched, so accounts already combined on a
// previous startup (or created fresh straight into the new scheme) are
// skipped.
//
// REFACTOR: this is now purely a one-time backfill for accounts that
// existed before saveUserInfo() started seeding "gold_1" at account
// creation (see that function's FIX comment) -- every account created
// since already has u:<username> "gold_1" from its first save, so this
// scan finds nothing left to do for them (existingGold1 != null skip
// below) and only ever touches genuinely pre-existing, not-yet-combined
// accounts.
//
// Combine strategy: every character's own gold_1 is summed (order doesn't
// matter here the way it does for migrateBankToUser()'s items -- plain
// numbers have no slot to collide over, only a total).
//
// FIX: if the combined total would exceed playerGoldMax
// (userserver/js/format.js) -- the same cap WU_SAVE_PLAYER_DATA's
// numberField(0, playerGoldMax) already enforces on every future gold_1
// save -- writing that total as-is would leave the account with a value
// no legitimate save could ever pass validation with again. This used to
// abort instead (leave "gold_1" unset entirely, keeping the account on
// its existing per-character fields), retried every startup in case the
// account later dropped under the cap on its own. That left some
// accounts permanently stuck un-combined -- an account that stays over
// the cap (which nothing in the game actually prevents, since gold_1 is
// only cap-checked on write, not decremented on its own) would simply
// never migrate. Now clamps instead: the combined total is capped at
// playerGoldMax and written as the account's shared "gold_1", same as
// the normal case below, so every account ends up combined and the
// "gold_1 must fit under playerGoldMax" invariant every future save
// relies on holds for every account, not just the ones that happened to
// be under the cap already. This does mean an over-cap account
// permanently loses whatever gold sat above playerGoldMax -- logged as a
// warning below since it's a real, irreversible loss, not just a
// deferral the way the old abort-and-retry was.
//
// Cleanup: once a combine succeeds for an account -- always, now, since
// there's no more abort path -- every combined character's now-redundant
// p:<playerName> "gold_1" field is deleted; there's no fallback reason
// left to keep it once the shared "gold_1" field exists.
//
// Uses the same scanKeys(...) helper as removeOldValues()/
// insertMissingPlayerKeys()/migrateGoldFields()/migrateBankToUser()
// above.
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

                    // Each name once: a name listed twice used to count that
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

// One-time (idempotent, re-run-safe) migration: renames the
// account-level "gold_1" field (u:<username>) to "bank_gold" -- a pure
// field rename, no value changes. "gold_1" was originally named to
// match gold_0/gold_1's per-character "currency type" scheme
// (WU_SAVE_PLAYER_DATA's two flat gold elements), but now that it's
// been fully account-level (a shared bank-style balance, not a second
// per-character currency) since migrateGold1ToUser() above started
// combining it, "bank_gold" is what the field actually represents.
//
// Chained automatically straight after migrateGold1ToUser() finishes
// (see that function's checkDone -- not just placed elsewhere in the
// same startup sequence) because it depends specifically on that
// function's result: every account's combined (or newly-seeded-zero)
// balance sitting under u:<username> "gold_1" is exactly what this
// renames. Running any earlier -- e.g. in parallel with
// migrateGoldFields()/migrateGold1ToUser() rather than strictly after --
// would race an account whose "gold_1" hasn't been combined yet, or
// isn't seeded yet, and either rename nothing (leaving that account
// needing another full restart to catch up) or, worse, rename an
// in-progress account's "gold_1" out from under migrateGold1ToUser()
// while it's still reading/writing it.
//
// migrateGold1ToUser() above is deliberately left writing "gold_1"
// itself, not "bank_gold" directly -- it's the migration that produces
// the pre-rename field this one consumes, so the two-step handoff (old
// migration writes the old name, this one renames it) works regardless
// of whether an account's "gold_1" was combined just now on this
// startup or was already sitting there from a previous deployment of
// this codebase, before "bank_gold" existed. saveUserInfo()/
// loadPlayerInfo()/savePlayerInfo() below, by contrast, are the
// steady-state read/write paths a player's own save/load actually goes
// through -- those are updated to use "bank_gold" directly, since by
// the time any of them can run, app/bootstrap.js has already awaited the full
// migrationReady chain (this function included), so "bank_gold" is
// guaranteed to be the current, populated field.
//
// Safe to run repeatedly: any user with no "gold_1" field left -- either
// already renamed on a previous startup (deleted as part of the rename
// below), or created fresh straight into "bank_gold" via
// saveUserInfo()'s creation-time seed -- is left untouched.
//
// `callback(err)` fires once every user has been checked (err is null
// on success).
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
