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

// Process-wide userserver state, imported by name instead of read from
// Node's `global` object (which hid every dependency). app/bootstrap.js fills
// it in at startup.
//
// The `let` exports are live bindings: importers always see the current
// value (e.g. DBLogic is null until main() connects to the database, then
// the real object). Only this module can reassign them, through the setters
// below. Nothing here imports userserver modules, so any module can import
// it without creating an import cycle.

// The loaded config.json (merged with config_local.json/production
// overrides). null until main() starts.
export let MainConfig = null;
export function setMainConfig(config) {
    MainConfig = config;
}

// The account/player logic (database/databaselogic.js) -- every database
// call goes through it; the database handler underneath
// (database/redis/redis.js) is only reached from there. null until main()
// has connected.
export let DBLogic = null;
export function setDatabase(dbLogic) {
    DBLogic = dbLogic;
}

// Connected gameservers (one WorldHandler each). Replaced, not mutated, on
// removal -- so a loop already iterating the old array is unaffected.
export let worldHandlers = [];
export function removeWorldHandler(wh) {
    worldHandlers = worldHandlers.filter((w) => w !== wh);
}

// Logged-in users, by name.
export const users = new Map();
