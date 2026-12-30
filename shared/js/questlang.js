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

// Reading quest and NPC dialogue from the language table (shared/data/lang.json).
// The gameserver picks an entry and sends its path (js/quests/questtext.js), and
// counts its lines; the web client looks the text up (js/quest/quest.js).

// Any lang dialogue shape -> [[speaker, text], ...]:
//   "text"               -> [[0, "text"]]
//   [0, "text"]          -> [[0, "text"]]
//   ["a", "b"]           -> [[0, "a"], [0, "b"]]
//   [[0, "a"], [1, "b"]] -> [[0, "a"], [1, "b"]]
export function normalizeLines(raw) {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw)) return [[0, String(raw)]];
    if (raw.length >= 2 && typeof raw[0] === 'number' && !Array.isArray(raw[1]))
        return [[raw[0] ? 1 : 0, String(raw[1])]];

    const lines = [];
    for (const entry of raw) {
        if (Array.isArray(entry)) {
            if (entry.length < 2) continue;
            lines.push([Number(entry[0]) ? 1 : 0, String(entry[1])]);
        } else if (entry !== undefined && entry !== null) {
            lines.push([0, String(entry)]);
        }
    }
    return lines;
}

// The value at `path` (array of keys/indices) in `table`, or undefined. `lookup`
// reads a key of an object in it: the client has other texts for touch screens.
export function getLangPath(table, path, lookup = (container, key) => container[key]) {
    if (!Array.isArray(path) || path.length === 0) return undefined;
    let value = table;
    for (const key of path) {
        if (value === undefined || value === null || typeof value !== 'object')
            return undefined;
        value = Array.isArray(value) ? value[key] : lookup(value, key);
    }
    return value;
}
