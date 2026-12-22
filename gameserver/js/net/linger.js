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

// How long a player whose connection is lost stays in the world, standing where
// they were, before they are saved and removed (config.json
// "disconnect_linger_seconds"; 0 = straight away). Without it, pulling the plug
// was a way out of any fight, with nothing lost.

import { MainConfig } from '../core/context.js';

const DEFAULT_SECONDS = 10;

export function lingerMs(config = MainConfig) {
    const v = config && config.disconnect_linger_seconds;
    return (Number.isFinite(v) && v >= 0 ? v : DEFAULT_SECONDS) * 1000;
}

// A player who logs back in before that gets this long to pick their character
// and enter, still standing in the world, and comes back right where they were.
export const REJOIN_MS = 60 * 1000;

// A connection that goes silent (no network, not closed) is only noticed when
// it stops answering pings: socket.io's own settings take up to 45 seconds.
// Notice within the linger time instead, but never pinging so tightly that a
// short hiccup drops a player.
export function pingTimes(config = MainConfig) {
    const total = Math.min(45000, Math.max(10000, lingerMs(config)));
    const pingTimeout = Math.min(20000, Math.round(total * 0.7));
    return { pingInterval: total - pingTimeout, pingTimeout };
}

// What is left of the linger time once the server hears of the loss. A silent
// connection was lost when its last packet came (silentMs ago), and the player
// has been standing there since. Measured from the packets, not from the pings,
// so that not answering those while playing on is no quicker way out.
export function lingerLeftMs(closeReason, silentMs, config = MainConfig) {
    const ms = lingerMs(config);
    return closeReason === 'ping timeout' ? Math.max(0, ms - silentMs) : ms;
}
