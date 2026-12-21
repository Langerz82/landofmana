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

// Per-key locks (../keylock.js) for DatabaseLogic's read-then-write steps.
// Every write to a locked value goes through its lock: an account's gems and
// notices ("user:"), a character's gold ("player:"), an account's invite
// rate limit ("invites:") and its remember-me tokens ("tokens:"). Release
// the lock before calling the caller back, so a callback can take the same
// lock again.

import { withLock } from '../keylock.js';

export const lockUser = (username, fn) => withLock('user:' + username, fn);
export const lockPlayer = (playerName, fn) => withLock('player:' + playerName, fn);
export const lockInvites = (username, fn) => withLock('invites:' + username, fn);
export const lockTokens = (username, fn) => withLock('tokens:' + username, fn);
