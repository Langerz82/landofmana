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

// One-shot "run this callback once, about N ms from now" timers, shared by
// the whole server (item blink/despawn, hurt flashes, stun ends, respawns,
// harvests, ...): one flat list of deadlines, checked by the game loop
// (core/gameloop.js) every few steps -- about every 48ms -- instead of one
// Node timer per call. Callers need cue- or cooldown-level accuracy only;
// recurring work goes on the game loop itself.

// Every how many ms bootstrap.js has the game loop call tick().
export const TICK_MS = 48;

const pending = new Map();
let nextToken = 1;

const Scheduler = {
    // Schedules `callback` to run once, approximately `delay` ms from now
    // (accurate to within TICK_MS). Returns a token usable with cancel().
    schedule(callback, delay) {
        const token = nextToken++;
        pending.set(token, { deadline: Date.now() + delay, callback });
        return token;
    },

    // Cancels a pending schedule() call. Safe no-op if it already fired, was
    // already cancelled, or token is null/undefined -- like clearTimeout().
    cancel(token) {
        if (token == null) return;
        pending.delete(token);
    },

    // Runs every callback that is due. Called by the game loop.
    tick(now = Date.now()) {
        // Deleting from a Map while iterating it is well-defined: entries
        // already visited or deleted are skipped, none are visited twice.
        for (const [token, entry] of pending) {
            if (now < entry.deadline) continue;
            // Removed before the call: callbacks often schedule or cancel
            // other entries (an item's blink schedules its despawn).
            pending.delete(token);
            try {
                entry.callback();
            } catch (err) {
                console.error('Scheduler: callback threw: ' + ((err && err.stack) || err));
            }
        }
    }
};

export default Scheduler;
