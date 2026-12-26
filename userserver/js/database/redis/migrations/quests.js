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

// Clears every player's in-progress quests ('newquests'/'newquests2') once
// ever: those saved when an npcQuestId meant a kind of NPC, not one NPC, can
// never match any NPC now.
//
// Saved quests don't show which kind they are, so the
// 'migrations:newquests_purged' key records that it ran. It is only set once
// every player has been cleared.
//
// `callback(err)` fires once every player has been checked (or immediately, if
// the key shows this already ran).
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
                    // Only marked done when every player was cleared, so that a
                    // failure is retried.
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

// Run by hand, with the "wipenewquests" console command (console/commands.js),
// whenever a quest-content change leaves players' in-progress quests pointing
// at quests or NPCs that no longer match.
//
// Deletes 'newquests' and 'newquests2' of every player. It has no "already run"
// guard, and must not get one: every call is meant to wipe whatever is saved
// now.
//
// `callback(err)` fires once every player has been tried; err is the first
// error, if any.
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

// Wipes every player's in-progress and completed quests once ever, for the
// change to 13-digit quest ids (gameserver questid.js): quests saved under
// other ids match nothing. The 'migrations:quests_wiped_questid' key records
// that it ran. It runs before any gameserver can connect, so no one is online
// to save old quests back. After that a wipe only happens when an operator
// types "wipequests" (console/commands.js).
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
