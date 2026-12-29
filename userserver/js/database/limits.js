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

// Caps on stored balances, for the database logic and the gold migrations.

// Gold cap -- the same bound WU_SAVE_PLAYER_DATA enforces on every
// gold_0/gold_1 save (shared/server/protocol/worlduser.js playerGoldMax).
// A stored value above it would fail that check at the player's next save.
export const PLAYER_GOLD_MAX = 999999999;

// Gems cap. No client message submits a raw gems value; gems only move by
// server-side increments (modifyGems()), each clamped into [0, GEMS_MAX].
export const GEMS_MAX = 999999999;

// How many of the addresses an account has logged in from are kept, the latest
// ones (accountlogic.js recordLogin()).
export const ACCOUNT_IPS_MAX = 20;

// Free gems a new account starts with. Guest accounts get them when they're
// saved as a real account instead (accountlogic.js upgradeGuest()).
export const NEW_ACCOUNT_GEMS = 2000;
