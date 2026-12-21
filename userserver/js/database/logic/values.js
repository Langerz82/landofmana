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

// Small helpers shared by DatabaseLogic's account and character rules.

// A stored whole number (null/missing counts as 0), or null if it isn't one
// -- the values Redis's HINCRBY would refuse to add to.
export const storedInt = (v) => {
    if (v === null || v === undefined) return 0;
    return /^-?\d+$/.test(String(v)) ? parseInt(v, 10) : null;
};
export const clamp = (v, max) => Math.max(0, Math.min(v, max));

// "Is this name taken": an exact match first (one cheap set lookup -- the
// usual case), then, only if that misses, every name compared
// case-insensitively, so "Bob" can't be registered next to "bob" (or a
// differently-cased old record). has(name, cb(err, found)) and
// list(cb(err, names)) are the DatabaseHandler set reads.
export function nameTaken(has, list, name, callback) {
    const nameLower = name.toLowerCase();
    has(name, (err, exact) => {
        if (!err && exact) {
            if (callback) callback(name, true);
            return;
        }
        list((err2, names) => {
            const lower = (names || []).map((n) => n.toLowerCase());
            if (callback) callback(name, lower.includes(nameLower));
        });
    });
}
