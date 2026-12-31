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

// The userserver's data migrations, one file per area:
//
//   keyprefixes.js     s:auction-*/l:looks-* -> gs:* key renames
//   gold.js            gold -> gold_0/gold_1 -> account gold -> bank_gold
//   bank.js            per-character banks -> one account bank
//   inventory.js       50 -> 30 inventory slots
//   looks.js           looks2 -> looks_b64 (+ the fixlegacylooks command)
//   quests.js          stale newquests purge, run-once quest wipes
//   positions.js       everyone back to the start ("movetostart")
//   xplevels.js        stats/gear after an XP-curve change ("xplevels")
//   names.js           poisoned username/player-name cleanup
//   readableformat.js  old comma-joined values -> readable JSON ("storageformat")
//   achievementtotals.js  saved achievements -> running totals
//   legacyitems.js     removes the old weapons and armor
//   energystat.js      removes the energy stat
//   bans.js            legacy ban records (on first ban load)
//   cleanup.js         opt-in key housekeeping (remove_old_values)
//   deps.js            the shared client/gold cap/ban helpers
//
// How they run: every startup, startMigrations() (below, called from the
// DatabaseHandler constructor) runs the startup ones in dependency order,
// and app/bootstrap.js waits for the returned promise before accepting connections.
// Each one either checks its own records and only changes what's still in
// the old shape (so re-running is harmless and an interrupted run carries
// on next time), or is a run-once step guarded by its own Redis key under
// migrations:* (re-armable on purpose -- see quests.js, xplevels.js). A
// couple are also reversible from the console (storageformat down,
// xplevels undo), which is why there's no single "last applied" version
// number. To add one: put it in its own file here, export it, add it to
// migrationMethods, and add a step below.
//
// migrationMethods is mixed onto DatabaseHandler.prototype (redis.js), so
// the console commands call them as DBH.wipeAllQuests(...) etc.

import { client } from './deps.js';
import { catchCallbackErrors } from '../redisclient.js';
import {
    replaceSkills,
    removeOldValues,
    insertMissingPlayerKeys,
    createPlayerKeys
} from './cleanup.js';
import {
    purgeStaleNewQuests,
    wipeAllNewQuests,
    wipeAllQuests,
    wipeQuestsOnce
} from './quests.js';
import { moveAllToStart } from './positions.js';
import {
    migrateGoldFields,
    migrateGold1ToUser,
    renameGold1ToBankGold
} from './gold.js';
import { migrateBankToUser } from './bank.js';
import { migrateInventorySize } from './inventory.js';
import { migrateLooksToBase64, resetLegacyLooksToDefault } from './looks.js';
import { migrateLegacyBans } from './bans.js';
import { migrateKeyPrefixes } from './keyprefixes.js';
import { sanitizeNames } from './names.js';
import { xpLevelsOnStartup, xpLevelMigrationMethods } from './xplevels.js';
import { formatMigrationMethods } from './readableformat.js';
import { achievementTotalsMigrationMethods } from './achievementtotals.js';
import { legacyItemsMigrationMethods } from './legacyitems.js';
import { energyStatMigrationMethods } from './energystat.js';

export { initMigrations } from './deps.js';
export { initXpLevelMigration } from './xplevels.js';
export { initFormatMigration } from './readableformat.js';
export { initAchievementTotalsMigration } from './achievementtotals.js';
export { initLegacyItemsMigration } from './legacyitems.js';
export { initEnergyStatMigration } from './energystat.js';
export {
    RENAME_EMAIL_QUEUE,
    stripName,
    planRenames,
    renameInCsv,
    renameInList
} from './names.js';

export const migrationMethods = {
    replaceSkills,
    removeOldValues,
    purgeStaleNewQuests,
    insertMissingPlayerKeys,
    createPlayerKeys,
    migrateGoldFields,
    migrateGold1ToUser,
    renameGold1ToBankGold,
    migrateBankToUser,
    migrateInventorySize,
    migrateLooksToBase64,
    resetLegacyLooksToDefault,
    wipeAllNewQuests,
    wipeAllQuests,
    moveAllToStart,
    wipeQuestsOnce,
    migrateLegacyBans,
    migrateKeyPrefixes,
    xpLevelsOnStartup,
    sanitizeNames,
    ...xpLevelMigrationMethods,
    ...formatMigrationMethods,
    ...achievementTotalsMigrationMethods,
    ...legacyItemsMigrationMethods,
    ...energyStatMigrationMethods
};

// Starts every startup migration; returns a promise that resolves once all
// of them have finished (rejects if any fails -- app/bootstrap.js then stops rather
// than serve possibly half-migrated data). `dbh` is the DatabaseHandler
// (migrationMethods are its methods); call initMigrations() first.
export function startMigrations(dbh, config) {
    // Runs dbh[name](callback) as a promise.
    // Migrations still running, for the progress line below.
    const running = new Set();
    const step = (name) =>
        new Promise((resolve, reject) => {
            running.add(name);
            // An exception in one of this migration's Redis callbacks (not
            // already handled per account) fails this step instead of
            // crashing the server.
            const failStep = (err) => {
                console.error('Startup migration ' + name + ' failed: ' + ((err && err.stack) || err));
                running.delete(name);
                reject(err);
            };
            const ret = catchCallbackErrors(failStep, () =>
                dbh[name]((err) => {
                    running.delete(name);
                    if (err) reject(err);
                    else resolve();
                })
            );
            // An exception inside the (async) migration itself would
            // otherwise never reach the callback above.
            if (ret && typeof ret.then === 'function') {
                ret.catch((err) => {
                    running.delete(name);
                    reject(err);
                });
            }
        });

    // A big database can take a while; say what is still running once a
    // minute, so a stuck migration shows up by name instead of as a
    // silent wait.
    const startedAt = Date.now();
    const progress = setInterval(() => {
        console.info(
            'Startup migrations still running after ' +
                Math.round((Date.now() - startedAt) / 1000) +
                's: ' +
                ([...running].join(', ') || '(between steps)')
        );
    }, 60 * 1000);
    if (progress.unref) progress.unref();

    // Renames s:auction-*/l:looks-* to gs:auction-*/gs:looks-*.
    // removeOldValues() deletes every s:auction-*/l:looks-* key, so it only
    // runs once the rename has finished -- otherwise it could wipe
    // auction/looks data before it was moved.
    const keyPrefixMigration = step('migrateKeyPrefixes');
    // Folds the per-world ban sets (b:bans-*) into the userserver-wide ban list
    // -- after the key renames, which move b:userbans there.
    const legacyBansMigration = keyPrefixMigration.then(() => step('migrateLegacyBans'));

    if (config.remove_old_values === 1) {
        keyPrefixMigration.then(
            () => {
                dbh.removeOldValues();
                dbh.insertMissingPlayerKeys();
            },
            () => {
                console.error(
                    'remove_old_values skipped: key prefix migration failed.'
                );
            }
        );
    }

    //dbh.replaceSkills();

    const goldMigration = step('migrateGoldFields');
    const bankMigration = step('migrateBankToUser');
    // Writes into whichever bank (account or legacy per-character)
    // migrateBankToUser() left each account on, so it runs after it.
    const inventoryMigration = bankMigration.then(() =>
        step('migrateInventorySize')
    );
    // Run-once purge of the pre-npcQuestId 'newquests' data.
    const newQuestsPurge = step('purgeStaleNewQuests');
    // Independent of the others (different fields entirely).
    const looksMigration = step('migrateLooksToBase64');
    // Run-once quest wipe for the 13-digit quest id change -- after the
    // newquests purge, since both clear quest fields.
    const questIdWipe = newQuestsPurge.then(() => step('wipeQuestsOnce'));

    // Wipe of every player's quests -- in progress and completed -- for
    // when quest ids change (they hold the map's base index and the NPC's
    // entity id, gameserver questid.js). Armed by the Redis key below:
    // missing or "true" -> wipe, then set it to "false" so it runs only
    // once. Give the key a new name whenever quest ids change again, so
    // every server wipes once more on its next start (the current name is
    // for the map-group change). To wipe again at the next start:
    //     redis-cli SET migrations:wipe_quests_entityids true
    // Runs before any gameserver can connect, so no one is online to save
    // old quests back. A failed wipe leaves the key as it was, so it is
    // retried at the next start.
    const WIPE_QUESTS_KEY = 'migrations:wipe_quests_entityids';
    const startupQuestWipe = questIdWipe.then(
        () =>
            new Promise((resolve, reject) => {
                client.get(WIPE_QUESTS_KEY, (err, value) => {
                    if (err) return reject(err);
                    if (value === 'false') {
                        console.info(WIPE_QUESTS_KEY + ' is false: quests kept.');
                        return resolve();
                    }
                    console.info(WIPE_QUESTS_KEY + ' is ' + (value === null ? 'not set' : value) + ': wiping every player\'s quests (once).');
                    step('wipeAllQuests').then(() => {
                        client.set(WIPE_QUESTS_KEY, 'false', (err3) => (err3 ? reject(err3) : resolve()));
                    }, reject);
                });
            })
    );

    // Run-once "xplevels run" -- after the inventory migration since both
    // write inventory/bank.
    const startupXpLevels = inventoryMigration.then(() =>
        step('xpLevelsOnStartup')
    );
    // Name cleanup renames u:/p: keys, so it runs once every migration above
    // has finished with them: one still writing to an account's old key would
    // leave a stray record behind. Then the readable storage format conversion
    // runs last, so nothing is still working on a value while it is converted.
    return Promise.all([
        goldMigration,
        bankMigration,
        inventoryMigration,
        startupXpLevels,
        newQuestsPurge,
        questIdWipe,
        startupQuestWipe,
        looksMigration,
        keyPrefixMigration,
        legacyBansMigration
    ])
        .then(() => step('sanitizeNames'))
        .then(() => step('migrateToReadableFormat'))
        // Achievements to running totals -- after the readable format, which
        // has already turned any old CSV achievements into totals.
        .then(() => step('migrateAchievementTotals'))
        // These too: every item list, auction and stats record is in the readable
        // format by now.
        .then(() => step('removeLegacyItems'))
        .then(() => step('removeEnergyStat'))
        .finally(() => clearInterval(progress));
}
