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

// Every message the user server sends, and what handles it (in
// userclientcallbacks.js). To add one: its type in shared/js/gametypes.js, a
// line here, and the method. `data` is the message without its type.
import Types from '../../shared/js/gametypes.js';

const M = Types.UserMessages;

const USER_MESSAGES = new Map([
    [Types.Messages.BI_SYNCTIME, (client, data) => client.onSyncTime(data)],
    [M.UC_VERSION, (client, data) => client.onVersion(data)],
    [M.UC_ERROR, (client, data) => client.onError(data)],
    [M.UC_NOTICE, (client, data) => client.onNotice(data)],
    [M.UC_USER_INFO, (client, data) => client.onUserInfo(data)],
    [M.UC_PLAYER_SUM, (client, data) => client.onPlayerSummary(data)],
    [M.UC_WORLDS, (client, data) => client.onWorlds(data)],
    [M.UC_WORLD_READY, (client, data) => client.onWorldReady(data)]
]);

export default USER_MESSAGES;
