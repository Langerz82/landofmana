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

// Achievements are stored as one running total per achievement: everything
// counted towards it, ever (monsters killed, damage done...). The rank is
// worked out from the total and the thresholds in shared/data/achievements.json
// -- nothing else is stored.
//
// The thresholds keep their meaning from before totals were stored: each rank
// needs its objectCount ON TOP of the ranks before it. With objectCount
// [10, 25, 50], rank 0 completes at 10 total, rank 1 at 35, rank 2 at 85.
// Counting past the last rank carries on (it is the leaderboard score), the
// achievement just stays complete.
//
// The XP already given for each achievement is stored too (xpPaid). Completing
// a rank pays that rank's XP (objectCount x xpMultiplier, both in
// achievements.json), but only as much as the achievement is owed under the
// current rules and hasn't been paid yet -- so changing the thresholds or the
// XP never pays a rank twice, and XP is never taken back.
//
// Used by the gameserver (world/taskhandler.js), the userserver (storage,
// the migration from rank + count, leaderboards) -- the clients still get
// [rank, count in that rank, objectCount] as before.

import AchievementJson from '../data/achievements.json' with { type: 'json' };

export const ACHIEVEMENTS = AchievementJson;

// The biggest total / XP stored (shared/server/protocol/worlduser.js
// achievementCountMax).
export const ACHIEVEMENT_TOTAL_MAX = 999999999;

const thresholdsOf = (index) => {
    const def = AchievementJson[index];
    return def && Array.isArray(def.objectCount) ? def.objectCount : [];
};

const toCount = (v) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n > 0 ? Math.min(n, ACHIEVEMENT_TOTAL_MAX) : 0;
};

// Where `total` puts achievement `index`:
//   completed  ranks completed (0 .. number of ranks)
//   rank       the rank shown (the one in progress; the last one once maxed)
//   count      progress in that rank (its objectCount once maxed)
//   objectCount  that rank's objectCount
//   maxed      every rank completed
export function achievementProgress(index, total) {
    const t = thresholdsOf(index);
    let left = toCount(total);
    let completed = 0;
    while (completed < t.length && left >= t[completed]) {
        left -= t[completed];
        completed++;
    }
    if (t.length === 0) return { completed: 0, rank: 0, count: 0, objectCount: 0, maxed: false };
    if (completed >= t.length) {
        const last = t.length - 1;
        return { completed, rank: last, count: t[last], objectCount: t[last], maxed: true };
    }
    return { completed, rank: completed, count: left, objectCount: t[completed], maxed: false };
}

// XP for completing rank `rank` of achievement `index`: objectCount x
// xpMultiplier, rounded down (as the gameserver always paid it).
export function achievementRankXp(index, rank) {
    const def = AchievementJson[index];
    const t = thresholdsOf(index);
    if (!def || rank < 0 || rank >= t.length) return 0;
    const mult = Number(def.xpMultiplier) || 0;
    return Math.max(0, ~~(t[rank] * mult));
}

// All the XP a running total has earned under the current rules: the XP of
// every completed rank.
export function achievementXpOwed(index, total) {
    const done = achievementProgress(index, total).completed;
    let xp = 0;
    for (let r = 0; r < done; ++r) xp += achievementRankXp(index, r);
    return Math.min(xp, ACHIEVEMENT_TOTAL_MAX);
}

// The running total for an old (rank, count) record: the objectCounts of the
// completed ranks plus the progress in the current one. (A maxed record --
// last rank, count == its objectCount -- comes out as the sum of all of them.)
export function achievementTotalFrom(index, rank, count) {
    const t = thresholdsOf(index);
    const r = Math.max(0, Math.min(Math.floor(Number(rank)) || 0, t.length));
    let total = 0;
    for (let i = 0; i < r; ++i) total += t[i];
    return toCount(total + toCount(count));
}

// A stored achievement record -> { index, total, xpPaid }. Takes the current
// form, and the older ones: { index, total } and { index, rank, count }. A
// record with no xpPaid was paid in full for its completed ranks (the
// gameserver always paid each rank as it completed), so xpPaid is what it is
// owed now.
export function toAchievementTotal(rec) {
    if (!rec || typeof rec !== 'object') return null;
    const index = Math.floor(Number(rec.index));
    if (!Number.isFinite(index) || index < 0) return null;
    const total =
        rec.total !== undefined && rec.total !== null
            ? toCount(rec.total)
            : achievementTotalFrom(index, rec.rank, rec.count);
    const xpPaid =
        rec.xpPaid !== undefined && rec.xpPaid !== null
            ? toCount(rec.xpPaid)
            : achievementXpOwed(index, total);
    return { index, total, xpPaid };
}

// { index, total } -> the old { index, rank, count } (for rolling the storage
// back to the old format).
export function toAchievementRankCount(rec) {
    const p = achievementProgress(rec.index, rec.total);
    return { index: rec.index, rank: p.rank, count: p.count };
}
