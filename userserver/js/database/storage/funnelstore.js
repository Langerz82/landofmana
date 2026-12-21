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

// Drop-off counter storage for DatabaseLogic. Mixed into
// DatabaseLogic.prototype by ../databaselogic.js.

export default class FunnelStore {
    // --- drop-off counters (../../services/funnel.js, which holds the rules): a
    // "funnelDay" record per day (step -> count), a "funnelAccount" record per
    // new account (day -> the day it was made, step -> the day it got there)
    // and a "funnelVisitors" set per day (hashed addresses).

    // A visitor's hashed address on `day`; callback(err, true if it is the
    // first visit that day). The day's set is deleted after keepMs.
    funnelAddVisitor(day, visitorId, keepMs, callback) {
        this.db.setAdd('funnelVisitors', day, visitorId, (err, added) => {
            if (err) return callback(err);
            if (added > 0) this.db.expire('funnelVisitors', day, keepMs);
            callback(null, added > 0);
        });
    }

    // Adds 1 to each of `steps` on `day`.
    funnelCount(day, steps) {
        this.db.batch(steps.map((step) => ['incrementField', 'funnelDay', day, step, 1]));
    }

    // callback(err, the day the account was made or null, the day it reached `step` or null)
    funnelAccountStep(username, step, callback) {
        this.db.getFields('funnelAccount', username, ['day', step], (err, r) => {
            if (err) return callback(err);
            callback(null, r[0] || null, r[1] || null);
        });
    }

    // Marks `step` reached on `day`; callback(err, true if it wasn't already).
    // The record is deleted after keepMs (counted from when it was made).
    funnelSetAccountStep(username, step, day, keepMs, callback) {
        this.db.setFieldIfNew('funnelAccount', username, step, day, (err, isNew) => {
            if (err) return callback(err);
            if (isNew && step === 'day') this.db.expire('funnelAccount', username, keepMs);
            callback(null, isNew);
        });
    }

    // SAVE ACCOUNT renamed the account: its record goes with it.
    funnelRenameAccount(oldName, newName, callback) {
        this.db.rename('funnelAccount', oldName, newName, callback);
    }

    // callback(err, [{ step: count, ... } or null, ...]) for each of `days`.
    funnelReadDays(days, callback) {
        this.db.batch(days.map((d) => ['getRecord', 'funnelDay', d]), callback);
    }
}
