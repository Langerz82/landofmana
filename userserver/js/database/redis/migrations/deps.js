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

// State every migration shares: the node-redis client (with redis.js's
// hgetarray/scanKeys shims attached), the gold cap, and the ban-record
// helpers. Set once by initMigrations(), called from the DatabaseHandler
// constructor (redis.js); the other files import these live bindings.

export let client;

// Gold cap migrateGold1ToUser() below clamps combined per-account gold_1
// totals to -- see that function's FIX comment. Unlike bankSlots above,
// this can't just move here wholesale: redis.js's own modifyGold()/
// addPlayerGoldOffline() enforce the exact same cap on live, non-migration
// gold writes, so playerGoldMax stays defined once in redis.js (with the
// full rationale/duplication comment there) and is handed in via
// initMigrations() below instead of being redeclared here.
export let playerGoldMax;

// Shared userserver-wide ban helpers (BANS_KEY, parseBanRecords) from redis.js, used by migrateLegacyBans() below. Handed
// in via initMigrations() rather than duplicated, since redis.js's live
// loadBans()/saveBans() must use exactly the same key and record format.
export let bans;

// Called once from the DatabaseHandler constructor (redis.js), right after
// it creates `client` (and attaches the hgetarray/scanKeys shims to it) --
// same "module-scoped state set up once, read by every function below"
// pattern redis.js itself uses for its own `client` variable.
export function initMigrations(deps) {
    client = deps.client;
    playerGoldMax = deps.playerGoldMax;
    bans = deps.bans;
}
