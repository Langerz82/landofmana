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

// Accounts that belong to one world although nobody is (or may be) logged in
// there, so that no other copy of their data is loaded meanwhile:
//   - a character was loaded into a gameserver, but its client hasn't entered
//     yet (playerloading.js). The one-time key stays valid for a while; until
//     then the account can only enter that same world, where a new load cancels
//     the old one.
//   - the link to a gameserver dropped with players in game (worldhandler.js
//     release()). They are still playing there, so inGame: treated as logged in
//     until the gameserver is back or has had time to give up.

import protocol from '../net/protocol.js';

const { LIMITS } = protocol;
// A little longer than the gameserver keeps the key.
const LOADED_MS = LIMITS.loginKeyTtlMs + 10 * 1000;

const reservations = new Map(); // username -> { worldKey, inGame, until }

function reserve(username, worldKey, inGame, ms) {
    reservations.set(username, { worldKey, inGame, until: Date.now() + ms });
}

export const reserveLoaded = (username, worldKey) => reserve(username, worldKey, false, LOADED_MS);
export const holdInGame = (username, worldKey) => reserve(username, worldKey, true, LIMITS.worldHoldMs);

// The account's reservation, or null.
export function findReservation(username) {
    const r = reservations.get(username);
    if (!r) return null;
    if (Date.now() < r.until) return r;
    reservations.delete(username);
    return null;
}

export function clearReservation(username) {
    reservations.delete(username);
}

// The gameserver is back: it announces whoever is still in game itself.
export function clearHeldPlayers(worldKey) {
    for (const [username, r] of reservations) {
        if (r.inGame && r.worldKey === worldKey) reservations.delete(username);
    }
}

// Accounts with a character save that is being written, or tried again. Kept
// here rather than by the world, which can close or lose its link before the
// save is through: loading the account then would bring back old data.
const saving = new Map(); // username -> how many

export const isBeingSaved = (username) => saving.has(username);

export async function whileSaving(username, write) {
    saving.set(username, (saving.get(username) || 0) + 1);
    try {
        return await write();
    } finally {
        const left = saving.get(username) - 1;
        if (left > 0) saving.set(username, left);
        else saving.delete(username);
    }
}

setInterval(() => {
    for (const username of [...reservations.keys()]) findReservation(username);
}, 60 * 1000).unref();
