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

import { nameListCodec } from '../storageformat.js';
import { client, playerGoldMax } from './deps.js';

// Runs once at every server startup -- kicked off unconditionally from
// the constructor above (see migrationReady there), which main.js awaits
// before it opens itself up to new connections (see migrationComplete in
// main.js). Does the legacy "gold" -> gold_0/gold_1 split for every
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

        let remaining = keys.length;
        let migratedCount = 0;
        let firstError = null;

        const checkDone = () => {
            remaining--;
            if (remaining === 0) {
                console.info(
                    'migrateGoldFields: complete -- migrated ' +
                        migratedCount +
                        ' of ' +
                        keys.length +
                        ' player(s).'
                );
                // Per-character gold_0/gold_1 now guaranteed to exist for every
                // player -- safe to combine gold_1 per account.
                migrateGold1ToUser((err2) => {
                    if (callback) callback(firstError || err2);
                });
            }
        };

        for (const pKey of keys) {
            client
                .multi()
                .hget(pKey, 'gold')
                .hget(pKey, 'gold_0')
                .hget(pKey, 'gold_1')
                .exec((err, raw) => {
                    if (err) {
                        console.error(
                            'migrateGoldFields: read failed for ' +
                                pKey +
                                ': ' +
                                JSON.stringify(err)
                        );
                        firstError = firstError || err;
                        checkDone();
                        return;
                    }

                    const [legacyGold, gold0, gold1] = raw;

                    // FIX: this skip check used to be commented out entirely, so
                    // this loop unconditionally re-derived gold_0/gold_1 from the
                    // legacy "gold" field on EVERY startup -- including players
                    // who'd already been split (or created fresh straight into
                    // gold_0/gold_1, never having had a "gold" field at all).
                    // Since "gold" is deleted the first time a player is actually
                    // split (see the hdel(pKey, "gold") below), every subsequent
                    // restart found no legacy field, computed legacyParts as [],
                    // and silently overwrote gold_0/gold_1 with 0 -- wiping real
                    // currency on every restart after the first. This was
                    // especially damaging for migrateGold1ToUser()'s
                    // abort-and-fallback accounts (see the FIX comment there):
                    // their per-character gold_1 IS the real, currently-active
                    // balance for an over-cap account, and this bug reset it to 0
                    // right before migrateGold1ToUser() re-summed it, letting an
                    // over-cap account silently "succeed" on the next restart with
                    // a bogus zeroed total instead of staying correctly aborted.
                    //
                    // gold_0 alone is a reliable "already split" signal: it's one
                    // of the two fields this function's own write below always
                    // sets together (in the same multi/exec), and it's also always
                    // set directly by a normal player save
                    // (DatabaseLogic.savePlayerInfo() -> this.savePlayerInfo()
                    // above) once a player exists at all -- so if it's present,
                    // there's nothing left to derive from a legacy "gold" field.
                    // gold_1 is deliberately NOT part of this check: unlike
                    // gold_0, migrateGold1ToUser() below intentionally deletes a
                    // player's per-character gold_1 once it's been successfully
                    // combined into the shared account-level field (see the
                    // Cleanup comment there), so a missing gold_1 on an
                    // already-split player just means that combine succeeded, not
                    // that this split still needs to run.
                    if (gold0 != null) {
                        checkDone();
                        return;
                    }

                    const legacyParts =
                        typeof legacyGold === 'string'
                            ? legacyGold.split(',')
                            : [];
                    const newGold0 = parseInt(legacyParts[0], 10) || 0;
                    const newGold1 = parseInt(legacyParts[1], 10) || 0;

                    client
                        .multi()
                        .hset(pKey, 'gold_0', newGold0)
                        .hset(pKey, 'gold_1', newGold1)
                        .hdel(pKey, 'gold')
                        .exec((err) => {
                            if (err) {
                                console.error(
                                    'migrateGoldFields: write failed for ' +
                                        pKey +
                                        ': ' +
                                        JSON.stringify(err)
                                );
                                firstError = firstError || err;
                            } else {
                                migratedCount++;
                            }
                            checkDone();
                        });
                });
        }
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

        let remaining = userKeys.length;
        let migratedCount = 0;
        let clampedCount = 0;
        let firstError = null;

        const checkDone = () => {
            remaining--;
            if (remaining === 0) {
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
                // Chain straight into renameGold1ToBankGold() below --
                // see that function's comment for why it has to run
                // after this one specifically, not just "at some point
                // during startup."
                renameGold1ToBankGold((err2) => {
                    if (callback) callback(firstError || err2);
                });
            }
        };

        for (const uKey of userKeys) {
            client
                .multi()
                .hget(uKey, 'gold_1')
                .hget(uKey, 'players')
                .hget(uKey, 'bank_gold')
                .exec((err, raw) => {
                    if (err) {
                        console.error(
                            'migrateGold1ToUser: read failed for ' +
                                uKey +
                                ': ' +
                                JSON.stringify(err)
                        );
                        firstError = firstError || err;
                        checkDone();
                        return;
                    }

                    const [existingGold1, playersCsv, existingBankGold] = raw;

                    // FIX: this used to only check "gold_1" for the
                    // already-migrated signal. But renameGold1ToBankGold()
                    // (below) deletes "gold_1" the moment it successfully
                    // renames it to "bank_gold" -- so on every subsequent
                    // restart, an already-fully-migrated account has no
                    // "gold_1" left, this skip check missed it, and the
                    // combine below re-ran from scratch. Every character's
                    // own p:<playerName> "gold_1" was *also* already deleted
                    // by that same earlier successful migration (see the
                    // Cleanup block below), so the "re-combine" always summed
                    // to 0, wrote a fresh "gold_1" of 0 back onto the
                    // account, and renameGold1ToBankGold() then immediately
                    // overwrote the account's real "bank_gold" balance with
                    // that 0 -- silently zeroing every account's shared gold
                    // on every single server restart. Checking "bank_gold"
                    // too (the migration's actual terminal state, produced by
                    // renameGold1ToBankGold()) fixes that: an account that's
                    // already fully migrated is skipped here regardless of
                    // whether "gold_1" happens to still exist.
                    if (existingGold1 != null || existingBankGold != null) {
                        // Already on the new field, or already renamed to
                        // "bank_gold" -- nothing to combine.
                        checkDone();
                        return;
                    }

                    const playerNames = nameListCodec.toArray(playersCsv);

                    if (playerNames.length === 0) {
                        // No characters at all yet -- nothing to combine, just seed a
                        // zero shared balance so this account counts as migrated.
                        client.hset(uKey, 'gold_1', 0, (err) => {
                            if (err) {
                                console.error(
                                    'migrateGold1ToUser: write failed for ' +
                                        uKey +
                                        ': ' +
                                        JSON.stringify(err)
                                );
                                firstError = firstError || err;
                            } else {
                                migratedCount++;
                                console.debug(
                                    'migrateGold1ToUser: [debug] migrated ' +
                                        uKey +
                                        ' -- no characters yet, seeded zero shared gold_1.'
                                );
                            }
                            checkDone();
                        });
                        return;
                    }

                    let playersRemaining = playerNames.length;
                    let total = 0;

                    playerNames.forEach((playerName) => {
                        client.hget(
                            'p:' + playerName,
                            'gold_1',
                            (err, value) => {
                                if (err) {
                                    console.error(
                                        'migrateGold1ToUser: read failed for p:' +
                                            playerName +
                                            ': ' +
                                            JSON.stringify(err)
                                    );
                                }

                                total += parseInt(value, 10) || 0;

                                playersRemaining--;
                                if (playersRemaining === 0) {
                                    // FIX: clamp rather than abort when the
                                    // combined total is over the cap -- see
                                    // this function's FIX comment above for
                                    // the full rationale. `total` (summed
                                    // from non-negative per-character
                                    // gold_1 fields, so never itself
                                    // negative) only needs a ceiling here,
                                    // not the Math.max(0, ...) floor
                                    // modifyGold()/modifyGems() also apply.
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
                                        total = Math.min(
                                            total,
                                            playerGoldMax
                                        );
                                    }

                                    client.hset(
                                        uKey,
                                        'gold_1',
                                        total,
                                        (err) => {
                                            if (err) {
                                                console.error(
                                                    'migrateGold1ToUser: write failed for ' +
                                                        uKey +
                                                        ': ' +
                                                        JSON.stringify(err)
                                                );
                                                firstError =
                                                    firstError || err;
                                                checkDone();
                                                return;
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
                                                    playerNames.join(
                                                        ', '
                                                    ) +
                                                    '].'
                                            );

                                            // The shared account-level gold_1 is now the source of
                                            // truth for this account -- each character's own
                                            // p:<playerName> "gold_1" field is redundant from here
                                            // on, so clean up the stale per-character copies rather
                                            // than leaving them behind.
                                            let deleteRemaining =
                                                playerNames.length;
                                            playerNames.forEach(
                                                (playerName) => {
                                                    client.hdel(
                                                        'p:' + playerName,
                                                        'gold_1',
                                                        (err2) => {
                                                            if (err2) {
                                                                console.warn(
                                                                    'migrateGold1ToUser: failed to delete stale p:' +
                                                                        playerName +
                                                                        ' gold_1 field: ' +
                                                                        JSON.stringify(
                                                                            err2
                                                                        )
                                                                );
                                                            }
                                                            deleteRemaining--;
                                                            if (
                                                                deleteRemaining ===
                                                                0
                                                            ) {
                                                                checkDone();
                                                            }
                                                        }
                                                    );
                                                }
                                            );
                                        }
                                    );
                                }
                            }
                        );
                    });
                });
        }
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
// the time any of them can run, main.js has already awaited the full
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

        let remaining = userKeys.length;
        let renamedCount = 0;
        let firstError = null;

        const checkDone = () => {
            remaining--;
            if (remaining === 0) {
                console.info(
                    'renameGold1ToBankGold: complete -- renamed ' +
                        renamedCount +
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
                .hget(uKey, 'gold_1')
                .hget(uKey, 'bank_gold')
                .exec((err, raw) => {
                    if (err) {
                        console.error(
                            'renameGold1ToBankGold: read failed for ' +
                                uKey +
                                ': ' +
                                JSON.stringify(err)
                        );
                        firstError = firstError || err;
                        checkDone();
                        return;
                    }

                    const [gold1, existingBankGold] = raw;

                    if (gold1 == null) {
                        // Nothing left to rename -- already renamed on a
                        // previous startup, or created fresh straight
                        // into "bank_gold".
                        checkDone();
                        return;
                    }

                    // Defensive: shouldn't normally happen (an account
                    // is either still on "gold_1" or already renamed to
                    // "bank_gold", never both), but if it does, don't
                    // silently discard whichever value loses -- log it
                    // so it can be investigated, then proceed with
                    // "gold_1" (the field every other migration/read/
                    // write path in this file still treats as the
                    // not-yet-renamed signal) as the source of truth.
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
                        .exec((err2) => {
                            if (err2) {
                                console.error(
                                    'renameGold1ToBankGold: write failed for ' +
                                        uKey +
                                        ': ' +
                                        JSON.stringify(err2)
                                );
                                firstError = firstError || err2;
                                checkDone();
                                return;
                            }

                            renamedCount++;
                            checkDone();
                        });
                });
        }
    });
}
