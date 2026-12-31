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

// Quest data resets: wipeAllNewQuests and wipeAllQuests (console commands), and
// those of the startup, purgeStaleNewQuests, wipeQuestsOnce and
// wipeQuestsOnStartup (startupresets.js says when these run). They run before any
// gameserver can connect, so no one is online to save old quests back.

import { client } from './deps.js';
import { onceAtStartup } from './startupresets.js';

// Every player's in-progress quests: those saved when an npcQuestId meant a kind
// of NPC, not one NPC, can never match any NPC now.
export function purgeStaleNewQuests(callback) {
    onceAtStartup('migrations:newquests_purged', '1', wipeAllNewQuests, callback);
}

// Every player's in-progress and completed quests, for the change to 13-digit
// quest ids (gameserver questid.js): quests saved under other ids match nothing.
export function wipeQuestsOnce(callback) {
    onceAtStartup('migrations:quests_wiped_questid', '1', wipeAllQuests, callback);
}

// The same, for when quest ids change again (they hold the map's base index and the
// NPC's entity id). To have it done at the next start:
//     redis-cli SET migrations:wipe_quests_entityids true
// (The "wipequests" console command does it at once.)
export function wipeQuestsOnStartup(callback) {
    onceAtStartup('migrations:wipe_quests_entityids', 'false', wipeAllQuests, callback);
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
