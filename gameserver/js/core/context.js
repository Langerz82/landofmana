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

// Process-wide state that other gameserver modules need, imported by name
// instead of read from Node's `global` object (which hid every dependency).
//
// The `let` exports are live bindings: importers always see the current
// value, so MainConfig reads the loaded config once main() has called
// setMainConfig(). Nothing here imports gameserver modules, so any module
// can import it without creating an import cycle (players/hashes used to be
// exported from main.js, which made worldserver.js and user/*.js import the
// entry point).

import { createLog } from '../../shared/server/logging.js';

// log.info(...)/log.warn(...) etc. -- see shared/server/logging.js.
export const log = createLog();

// The loaded config.json (merged with config_local.json/production
// overrides). Undefined until main() starts the server.
export let MainConfig;
export function setMainConfig(config) {
    MainConfig = config;
}

// Online players, and the session hashes handed over by the userserver.
// Mutated in place, never reassigned.
export const players = new Map();
export const hashes = new Map();
// username -> when that account last entered this world (kept a few seconds;
// user/userhandler.js handleLoadPlayerData).
export const recentEntries = new Map();
