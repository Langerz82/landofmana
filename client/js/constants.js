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

// Shared client constants as ES module exports.

// Network / timing.
export const G_LATENCY = 75;
export const G_ROUNDTRIP = G_LATENCY * 2;
export const G_UPDATE_INTERVAL = 16;

// Constant wait (ms) between the local player asking to move and actually
// starting to move on screen. The move packet (CW_MOVE / CW_MOVEPATH) is sent
// straight away; this wait gives it time to reach the server, so both sides
// start walking at about the same moment instead of the client running a full
// one-way latency ahead. The server holds a packet that arrives early until
// the same point (gameserver/js/core/constants.js's G_MOVE_DELAY) -- keep the two
// equal.
export const G_MOVE_DELAY = 100;

// Map.
export { G_TILESIZE } from '../shared/js/constants.js';

export const ATTACK_MAX = 1000;

// How long after dying (ms) the player can respawn: the Respawn button counts
// down to it. The server holds an earlier revive until then and ignores the
// player's attacks and moves meanwhile (gameserver/js/packets/packethandler.js's
// REVIVE_DELAY_MS) -- keep the two equal, and never lower here.
export const REVIVE_DELAY_MS = 5000;
