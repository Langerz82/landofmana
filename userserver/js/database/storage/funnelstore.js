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

    // A visitor's hashed address on `day`: whether it is the first visit that
    // day. The day's set is deleted after keepMs.
    async funnelAddVisitor(day, visitorId, keepMs) {
        const added = await this.db.setAdd('funnelVisitors', day, visitorId);
        if (added > 0) await this.db.expire('funnelVisitors', day, keepMs);
        return added > 0;
    }

    // Adds 1 to each of `steps` on `day`.
    funnelCount(day, steps) {
        return this.db.batch(steps.map((step) => ['incrementField', 'funnelDay', day, step, 1]));
    }

    // { dayMade, reached }: the day the account was made and the day it
    // reached `step`, each or null.
    async funnelAccountStep(username, step) {
        const [dayMade, reached] = await this.db.getFields('funnelAccount', username, ['day', step]);
        return { dayMade: dayMade || null, reached: reached || null };
    }

    // Marks `step` reached on `day`: true if it wasn't already.
    // The record is deleted after keepMs (counted from when it was made).
    async funnelSetAccountStep(username, step, day, keepMs) {
        const isNew = await this.db.setFieldIfNew('funnelAccount', username, step, day);
        if (isNew && step === 'day') await this.db.expire('funnelAccount', username, keepMs);
        return isNew;
    }

    // SAVE ACCOUNT renamed the account: its record goes with it.
    funnelRenameAccount(oldName, newName) {
        return this.db.rename('funnelAccount', oldName, newName);
    }

    // [{ step: count, ... } or null, ...] for each of `days`.
    funnelReadDays(days) {
        return this.db.batch(days.map((d) => ['getRecord', 'funnelDay', d]));
    }
}
