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

// Constants the clients and the servers must agree on.

// The width and height of a map tile, in pixels.
export const G_TILESIZE = 16;

// Constant wait (ms) between a player asking to move and actually starting to.
// The client sends the move packet (CW_MOVE / CW_MOVEPATH) straight away and starts
// walking G_MOVE_DELAY later; a packet that reaches the server sooner than that (by
// its client world-time stamp) is held until the same point, at most G_MOVE_DELAY
// (gameserver/js/packets/movementhandler.js's defer()). So both sides start the move
// together, instead of the client running a full one-way latency ahead.
// (godot-client/scripts/core/constants.gd has it too: keep the two equal.)
export const G_MOVE_DELAY = 100;

// A player's attack rate: one attack per ATTACK_INTERVAL ms. The server holds one
// that arrives early until it's due (gameserver/js/packets/combathandler.js
// handleAttack()).
export const ATTACK_INTERVAL = 1000;

// How long after dying (ms) a player can respawn: the clients' Respawn button
// counts down to it.
// SECURITY: a modified client could revive immediately -- making PvP deaths free
// and letting two accounts farm kills on each other. So the server holds an earlier
// revive until then, and ignores the player's attacks and moves meanwhile
// (gameserver/js/packets/packethandler.js handleRevive()).
// (godot-client/scripts/core/constants.gd has it too: keep the two equal.)
export const REVIVE_DELAY_MS = 5000;

// The node kind that is a chest (Node.CHEST_KIND), as sent in every spawn message.
export const CHEST_KIND = 99;
