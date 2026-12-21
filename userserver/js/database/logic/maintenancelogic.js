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

// The console's data maintenance commands for DatabaseLogic: each passes
// straight through to the database handler. Mixed into
// DatabaseLogic.prototype by ../databaselogic.js.

export default class MaintenanceLogic {
    // Data maintenance from the userserver console (console/commands.js);
    // the migrations themselves are in database/redis/migrations/.
    resetLegacyLooksToDefault(callback) {
        this.db.resetLegacyLooksToDefault(callback);
    }

    wipeAllNewQuests(callback) {
        this.db.wipeAllNewQuests(callback);
    }

    wipeAllQuests(callback) {
        this.db.wipeAllQuests(callback);
    }

    migrateXpLevels(mode, isOnline, callback) {
        this.db.migrateXpLevels(mode, isOnline, callback);
    }

    undoXpLevels(isOnline, callback) {
        this.db.undoXpLevels(isOnline, callback);
    }

    clearXpLevelsBackup(callback) {
        this.db.clearXpLevelsBackup(callback);
    }

    getXpLevelsStartup(callback) {
        this.db.getXpLevelsStartup(callback);
    }

    setXpLevelsStartup(enabled, callback) {
        this.db.setXpLevelsStartup(enabled, callback);
    }

    storageFormatStatus(callback) {
        this.db.storageFormatStatus(callback);
    }

    migrateToReadableFormat(callback) {
        this.db.migrateToReadableFormat(callback);
    }

    migrateToLegacyFormat(callback) {
        this.db.migrateToLegacyFormat(callback);
    }

    // Rollback only: saved achievements from running totals back to rank +
    // count (database/redis/migrations/achievementtotals.js).
    achievementTotalsDown(callback) {
        this.db.achievementTotalsDown(callback);
    }

    // After changing achievements.json: the XP given for every achievement set
    // to what the new rules pay, with no XP given (migrations/achievementtotals.js).
    achievementXpRebase(callback) {
        this.db.achievementXpRebase(callback);
    }
}
