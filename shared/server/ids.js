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

// Entity ids on the wire. Every entity on a map shares one id space, and the
// gameserver's packet checks refuse anything above ENTITY_ID_MAX. Players use
// their connection's id, from CONNECTION_ID_MIN up; everything else on a map
// (mobs, NPCs, dropped items) stays below it. Both ranges are reused once
// they run out, so a long uptime can't push ids out of range or make an item
// collide with a player.
export const CONNECTION_ID_MIN = 50000;
export const ENTITY_ID_MAX = 99999;
