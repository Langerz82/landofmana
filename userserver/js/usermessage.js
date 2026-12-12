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

import _ from 'underscore';

// import Quest from './quest.js'; // commented out in original

import Types from '../shared/js/gametypes.js';

const UserMessages = {};

// Base Message class
class Message {
    // Base class can be empty or have common methods if needed
}

// WorldReady
UserMessages.WorldReady = class extends Message {
    constructor(user, protocol, address, port) {
        super();
        this.user = user;
        this.protocol = protocol;
        this.address = address;
        this.port = port;
    }

    serialize() {
        return [
            Types.UserMessages.UC_WORLD_READY,
            this.user.name,
            this.user.playerName,
            this.user.sessionHash,
            this.protocol,
            this.address,
            this.port
        ];
    }
};

// LoadPlayerAuctions
UserMessages.LoadPlayerAuctions = class extends Message {
    constructor(data) {
        super();
        this.data = data;
    }

    serialize() {
        return [Types.UserMessages.UW_LOAD_PLAYER_AUCTIONS].concat(this.data);
    }
};

// LoadGuilds: this world's saved guilds as one JSON string ('' if none yet).
UserMessages.LoadGuilds = class extends Message {
    constructor(json) {
        super();
        this.json = json || '';
    }

    serialize() {
        return [Types.UserMessages.UW_LOAD_GUILDS, this.json];
    }
};

// LoadPlayerLooks
UserMessages.LoadPlayerLooks = class extends Message {
    constructor(data) {
        super();
        this.data = data;
    }

    serialize() {
        return [Types.UserMessages.UW_LOAD_PLAYER_LOOKS].concat(this.data);
    }
};

// LoadUserBans
UserMessages.LoadUserBans = class extends Message {
    constructor(data) {
        super();
        this.data = data;
    }

    serialize() {
        return [Types.UserMessages.UW_LOAD_USER_BANS].concat(this.data);
    }
};

// Leaderboard: every player's [name, exp, pk, pd] (leaderboard.js).
UserMessages.Leaderboard = class extends Message {
    constructor(rows) {
        super();
        this.rows = rows;
    }

    serialize() {
        return [Types.UserMessages.UW_LEADERBOARD, this.rows];
    }
};

// SendLoadPlayerData
UserMessages.SendLoadPlayerData = class extends Message {
    constructor(playerName, playerData) {
        super();
        this.playerName = playerName;
        this.playerData = playerData;
    }

    serialize() {
        return [
            Types.UserMessages.UW_LOAD_PLAYER_DATA,
            this.playerName,
            this.playerData
        ];
    }
};

export default UserMessages;
