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

// What the game server's messages do (gameclient/gamemessages.js says which
// method each one goes to). The methods are split by subject across the files
// below; each install* call adds one file's to ClientCallbacks.prototype.
import { installClientCallbacksMap } from './clientcallbacksmap.js';
import { installClientCallbacksSpawn } from './clientcallbacksspawn.js';
import { installClientCallbacksMovement } from './clientcallbacksmovement.js';
import { installClientCallbacksUpdates } from './clientcallbacksupdates.js';
import { installClientCallbacksPlayerState } from './clientcallbacksplayerstate.js';
import { installClientCallbacksCombat } from './clientcallbackscombat.js';
import { installClientCallbacksQuest } from './clientcallbacksquest.js';
import { installClientCallbacksInventory } from './clientcallbacksinventory.js';
import { installClientCallbacksSkills } from './clientcallbacksskills.js';
import { installClientCallbacksSocial } from './clientcallbackssocial.js';

export default class ClientCallbacks {
    constructor(client) {
        this.client = client;
    }
}

installClientCallbacksMap(ClientCallbacks.prototype);
installClientCallbacksSpawn(ClientCallbacks.prototype);
installClientCallbacksMovement(ClientCallbacks.prototype);
installClientCallbacksUpdates(ClientCallbacks.prototype);
installClientCallbacksPlayerState(ClientCallbacks.prototype);
installClientCallbacksCombat(ClientCallbacks.prototype);
installClientCallbacksQuest(ClientCallbacks.prototype);
installClientCallbacksInventory(ClientCallbacks.prototype);
installClientCallbacksSkills(ClientCallbacks.prototype);
installClientCallbacksSocial(ClientCallbacks.prototype);
