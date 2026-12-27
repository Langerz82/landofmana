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

// The console's data maintenance commands (console/commands.js) for
// DatabaseLogic: each runs one of the migrations in database/redis/migrations/.
// Mixed into DatabaseLogic.prototype by ../databaselogic.js.

// The migrations take a callback(err, result); everything above the database
// handler uses promises.
const promised = (run) =>
    new Promise((resolve, reject) => {
        run((err, result) => (err ? reject(err) : resolve(result)));
    });

export default class MaintenanceLogic {
    resetLegacyLooksToDefault() {
        return promised((done) => this.db.resetLegacyLooksToDefault(done));
    }

    wipeAllNewQuests() {
        return promised((done) => this.db.wipeAllNewQuests(done));
    }

    wipeAllQuests() {
        return promised((done) => this.db.wipeAllQuests(done));
    }

    moveAllToStart() {
        return promised((done) => this.db.moveAllToStart(done));
    }

    migrateXpLevels(mode, isOnline) {
        return promised((done) => this.db.migrateXpLevels(mode, isOnline, done));
    }

    undoXpLevels(isOnline) {
        return promised((done) => this.db.undoXpLevels(isOnline, done));
    }

    clearXpLevelsBackup() {
        return promised((done) => this.db.clearXpLevelsBackup(done));
    }

    // The raw key: null, 'true' or 'false'.
    getXpLevelsStartup() {
        return promised((done) => this.db.getXpLevelsStartup(done));
    }

    setXpLevelsStartup(enabled) {
        return promised((done) => this.db.setXpLevelsStartup(enabled, done));
    }

    storageFormatStatus() {
        return promised((done) => this.db.storageFormatStatus(done));
    }

    migrateToReadableFormat() {
        return promised((done) => this.db.migrateToReadableFormat(done));
    }

    migrateToLegacyFormat() {
        return promised((done) => this.db.migrateToLegacyFormat(done));
    }

    // Rollback only: saved achievements from running totals back to rank +
    // count (database/redis/migrations/achievementtotals.js).
    achievementTotalsDown() {
        return promised((done) => this.db.achievementTotalsDown(done));
    }

    // After changing achievements.json: the XP given for every achievement set
    // to what the new rules pay, with no XP given (migrations/achievementtotals.js).
    achievementXpRebase() {
        return promised((done) => this.db.achievementXpRebase(done));
    }
}
