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

// Quest data resets: purgeStaleNewQuests and wipeQuestsOnce (run-once, flag
// gated, at startup), wipeAllNewQuests and wipeAllQuests (console commands,
// and the startup wipe armed by migrations:wipe_quests_entityids).

import { client } from './deps.js';

// One-time (run-once-ever, never re-run) startup migration. The
// npcQuestId scheme changed from "shared by every NPC of the same kind"
// to "globally unique per NPC instance" (see gameserver's
// entity/npcstatic.js / entity/npcmove.js). Every already-saved
// 'newquests' entry (a player's active/in-progress quest list -- see
// saveQuests()/loadQuests() below) was written under the old scheme, so
// its stored npcQuestId can never match any NPC again -- those quests
// are permanently stuck, un-completable dead weight rather than harmless
// leftovers. This clears 'newquests'/'newquests2' for every player
// exactly once -- the first startup after this migration exists -- and
// never touches them again afterward.
//
// Unlike removeOldValues() above (config-gated via remove_old_values,
// and re-runs in full every time an admin opts in -- fine for that
// function's other one-off keys, wrong for a *live* field), this always
// runs, every startup, same as migrateGoldFields()/migrateBankToUser()
// below -- but the 'migrations:newquests_purged' flag makes the *work*
// run only once ever: a plain top-level key (not a per-player hash
// field, since "does this player already have newquests" isn't a valid
// signal -- a legitimately-saved post-migration quest looks identical to
// a stale pre-migration one), checked before doing anything and set only
// after every player has been purged. A server that's already migrated
// skips the whole client.keys('p:*', ...) scan on every subsequent
// restart, no matter how many quests get saved under the new scheme in
// between.
//
// `callback(err)` fires once every player has been checked (or
// immediately, if the flag shows this already ran).
export function purgeStaleNewQuests(callback) {
    const flagKey = 'migrations:newquests_purged';

    client.get(flagKey, (err, already) => {
        if (err) {
            console.error(
                'purgeStaleNewQuests: flag read failed: ' +
                    JSON.stringify(err)
            );
            if (callback) callback(err);
            return;
        }

        if (already) {
            console.info('purgeStaleNewQuests: already run, skipping.');
            if (callback) callback(null);
            return;
        }

        client.scanKeys('p:*', (err2, keys) => {
            if (err2) {
                if (callback) callback(err2);
                return;
            }

            if (keys.length === 0) {
                console.info(
                    'purgeStaleNewQuests: no players found, nothing to purge.'
                );
                client.set(flagKey, '1', (err3) => {
                    if (callback) callback(err3 || null);
                });
                return;
            }

            let remaining = keys.length;
            let firstError = null;

            const checkDone = () => {
                remaining--;
                if (remaining === 0) {
                    console.info(
                        'purgeStaleNewQuests: complete -- cleared stale newquests for ' +
                            keys.length +
                            ' player(s).'
                    );
                    // FIX: only marked done when every player was cleared -- it
                    // used to be marked done even after a failure, so those
                    // players' stale quests were never purged.
                    if (firstError) {
                        if (callback) callback(firstError);
                        return;
                    }
                    client.set(flagKey, '1', (err4) => {
                        if (callback) callback(err4 || null);
                    });
                }
            };

            for (const pKey of keys) {
                client
                    .multi()
                    .hdel(pKey, 'newquests')
                    .hdel(pKey, 'newquests2')
                    .exec((err5) => {
                        if (err5) {
                            console.error(
                                'purgeStaleNewQuests: hdel failed for ' +
                                    pKey +
                                    ': ' +
                                    JSON.stringify(err5)
                            );
                            firstError = firstError || err5;
                        }
                        checkDone();
                    });
            }
        });
    });
}

// ONE-OFF, MANUAL, ADMIN-TRIGGERED, REPEATABLE -- unlike purgeStaleNewQuests()
// above, this is NOT wired into migrationReady (redis.js's constructor),
// doesn't run on its own at startup, and isn't gated behind a "run once
// ever" flag. It's invoked explicitly (see console/commands.js's "wipenewquests" admin
// console command) whenever an operator wants to unconditionally clear
// every player's in-progress quest list right now -- e.g. after a
// quest-content change that leaves currently-saved 'newquests'/'newquests2'
// entries pointing at quest/NPC data that no longer exists or no longer
// matches, the same class of problem purgeStaleNewQuests() was built to
// clean up once for the npcQuestId format change, but here triggered on
// demand and re-runnable, rather than tied to that one historical migration
// and its self-disabling 'migrations:newquests_purged' flag.
//
// Deliberately has no flag and no staleness check -- every call wipes
// whatever's currently saved, not just leftovers from before some cutoff.
// That's the whole point (an operator decides when it's needed), so don't
// add a "already run" guard here the way purgeStaleNewQuests() has one --
// doing so would silently turn the second and every later intentional call
// into a no-op.
//
// Deletes both 'newquests' (the live saveQuests()/loadQuests() field) and
// 'newquests2' for every player key found via scanKeys('p:*', ...) -- same
// scan/multi-hdel shape as purgeStaleNewQuests() above. hdel on a field
// that isn't present is a harmless no-op, so players with no in-progress
// quests are simply skipped over (still counted, not treated as an error).
//
// `callback(err)` fires once every player has been checked -- err is the
// first error encountered, if any (every player is still attempted even if
// an earlier one fails).
export function wipeAllNewQuests(callback) {
    client.scanKeys('p:*', (err, keys) => {
        if (err) {
            if (callback) callback(err);
            return;
        }

        if (keys.length === 0) {
            console.info(
                'wipeAllNewQuests: no players found, nothing to wipe.'
            );
            if (callback) callback(null);
            return;
        }

        let remaining = keys.length;
        let firstError = null;

        const checkDone = () => {
            remaining--;
            if (remaining === 0) {
                console.info(
                    'wipeAllNewQuests: complete -- wiped newquests for ' +
                        keys.length +
                        ' player(s).'
                );
                if (callback) callback(firstError);
            }
        };

        for (const pKey of keys) {
            client
                .multi()
                .hdel(pKey, 'newquests')
                .hdel(pKey, 'newquests2')
                .exec((err2) => {
                    if (err2) {
                        console.error(
                            'wipeAllNewQuests: hdel failed for ' +
                                pKey +
                                ': ' +
                                JSON.stringify(err2)
                        );
                        firstError = firstError || err2;
                    }
                    checkDone();
                });
        }
    });
}

// ONE-OFF, MANUAL, ADMIN-TRIGGERED, REPEATABLE -- the "wipequests" console
// command (console/commands.js). Like wipeAllNewQuests() above, but clears every
// player's completed quests ('completeQuests') as well as their in-progress
// ones ('newquests'/'newquests2'), so everyone starts every quest again --
// e.g. after the quest ids changed (questid.js on the gameserver). A player
// with no 'completeQuests' field loads with none (playerpersistence.js), so
// deleting it is the same as an empty list. Same scan/multi-hdel shape and
// `callback(err)` contract as wipeAllNewQuests().
export function wipeAllQuests(callback) {
    client.scanKeys('p:*', (err, keys) => {
        if (err) {
            if (callback) callback(err);
            return;
        }

        if (keys.length === 0) {
            console.info('wipeAllQuests: no players found, nothing to wipe.');
            if (callback) callback(null);
            return;
        }

        let remaining = keys.length;
        let firstError = null;

        const checkDone = () => {
            remaining--;
            if (remaining === 0) {
                console.info(
                    'wipeAllQuests: complete -- wiped in-progress and completed quests for ' +
                        keys.length +
                        ' player(s).'
                );
                if (callback) callback(firstError);
            }
        };

        for (const pKey of keys) {
            client
                .multi()
                .hdel(pKey, 'newquests')
                .hdel(pKey, 'newquests2')
                .hdel(pKey, 'completeQuests')
                .exec((err2) => {
                    if (err2) {
                        console.error(
                            'wipeAllQuests: hdel failed for ' +
                                pKey +
                                ': ' +
                                JSON.stringify(err2)
                        );
                        firstError = firstError || err2;
                    }
                    checkDone();
                });
        }
    });
}

// RUN ONCE, AT STARTUP -- the automatic, one-off version of wipeAllQuests()
// for the change to 13-digit quest ids (gameserver questid.js): quests saved
// under the old ids no longer match any quest, so every player's in-progress
// and completed quests are wiped the first time a userserver with this code
// starts, then never again -- the 'migrations:quests_wiped_questid' flag key
// records that it ran. It runs from migrationReady (redis.js), before any
// gameserver can connect, so no one is online to save old quests back. After
// that a wipe only happens when an operator types "wipequests" (console/commands.js).
export function wipeQuestsOnce(callback) {
    const flagKey = 'migrations:quests_wiped_questid';

    client.get(flagKey, (err, already) => {
        if (err) {
            console.error(
                'wipeQuestsOnce: flag read failed: ' + JSON.stringify(err)
            );
            if (callback) callback(err);
            return;
        }
        if (already) {
            console.info('wipeQuestsOnce: already run, skipping.');
            if (callback) callback(null);
            return;
        }
        console.info(
            'wipeQuestsOnce: quest ids changed -- wiping every player\'s quests (once).'
        );
        wipeAllQuests((err2) => {
            // Only mark it done if every player was wiped, so a failure is
            // retried at the next start.
            if (err2) {
                if (callback) callback(err2);
                return;
            }

            client.set(flagKey, '1', (err3) => {
                if (callback) callback(err3 || null);
            });
        });
    });
}
