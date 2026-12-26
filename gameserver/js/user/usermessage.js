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

import { Types } from '../core/common.js';

class Message {}

const UserMessages = {};

UserMessages.UpdatePlayerCount = class UpdatePlayerCount extends Message {
    constructor(count, maxCount) {
        super();
        this.count = count;
        this.maxCount = maxCount;
    }
    serialize() {
        return [
            Types.UserMessages.WU_UPDATE_PLAYER_COUNT,
            this.count,
            this.maxCount
        ];
    }
};

UserMessages.SendPlayerGold = class SendPlayerGold extends Message {
    constructor(name, gold) {
        super();
        this.name = name;
        this.gold = gold;
    }
    serialize() {
        return [Types.UserMessages.WU_ADD_PLAYER_GOLD, this.name, this.gold];
    }
};

UserMessages.SavePlayerAuctions = class SavePlayerAuctions extends Message {
    constructor(data) {
        super();
        this.data = data;
    }
    serialize() {
        return [Types.UserMessages.WU_SAVE_PLAYER_AUCTIONS].concat(this.data);
    }
};

UserMessages.SaveGuilds = class SaveGuilds extends Message {
    constructor(json) {
        super();
        this.json = json;
    }
    serialize() {
        return [Types.UserMessages.WU_SAVE_GUILDS, this.json];
    }
};

UserMessages.SavePlayerLooks = class SavePlayerLooks extends Message {
    constructor(data) {
        super();
        this.data = data;
    }
    // [type, prices] -- prices is an array of numbers.
    serialize() {
        return [Types.UserMessages.WU_SAVE_PLAYER_LOOKS, this.data];
    }
};

UserMessages.SaveUserBans = class SaveUserBans extends Message {
    constructor(data) {
        super();
        this.data = data;
    }
    serialize() {
        return [Types.UserMessages.WU_SAVE_USER_BANS, this.data];
    }
};

UserMessages.ServerInfo = class ServerInfo extends Message {
    constructor(config, count) {
        super();
        this.config = config;
        this.count = count || 0;
    }
    serialize() {
        return [
            Types.UserMessages.WU_GAMESERVER_INFO,
            this.config.world_name,
            this.count,
            this.config.nb_players_per_world,
            this.config.address,
            this.config.port,
            this.config.user_password,
            this.config.world_key
        ];
    }
};

// Sent after every save message that answers a UW_WORLD_SAVE (see
// UserServerLink.handleWorldSave), so the userserver can tell the whole save has
// arrived before it shuts down.
UserMessages.WorldSaveDone = class WorldSaveDone extends Message {
    serialize() {
        return [Types.UserMessages.WU_WORLD_SAVE_DONE];
    }
};

// Asks the userserver for a confirmed save before a local shutdown (see
// Lifecycle.closeServer); answered with UW_WORLD_SAVED.
UserMessages.WorldSaveRequest = class WorldSaveRequest extends Message {
    serialize() {
        return [Types.UserMessages.WU_WORLD_SAVE_REQUEST];
    }
};

UserMessages.SavePlayersList = class SavePlayersList extends Message {
    constructor(data) {
        super();
        this.data = data;
    }
    serialize() {
        return [Types.UserMessages.WU_SAVE_PLAYERS_LIST, this.data];
    }
};

UserMessages.playerLoggedIn = class playerLoggedIn extends Message {
    constructor(status, username, playerName) {
        super();
        this.status = status;
        this.username = username;
        this.playerName = playerName;
    }
    serialize() {
        return [
            Types.UserMessages.WU_PLAYER_LOGGED_IN,
            this.status,
            this.username,
            this.playerName
        ];
    }
};

// The connection was lost, the player is still in the world (net/linger.js).
UserMessages.PlayerLost = class PlayerLost extends Message {
    constructor(username, playerName) {
        super();
        this.username = username;
        this.playerName = playerName;
    }
    serialize() {
        return [Types.UserMessages.WU_PLAYER_LOST, this.username, this.playerName];
    }
};

UserMessages.RejoinFailed = class RejoinFailed extends Message {
    constructor(username, playerName) {
        super();
        this.username = username;
        this.playerName = playerName;
    }
    serialize() {
        return [Types.UserMessages.WU_REJOIN_FAILED, this.username, this.playerName];
    }
};

UserMessages.SavePlayerData = class SavePlayerData extends Message {
    constructor(playerName, playerData, update) {
        super();
        this.playerName = playerName;
        this.playerData = playerData;
        this.update = update;
    }
    serialize() {
        return [
            Types.UserMessages.WU_SAVE_PLAYER_DATA,
            this.playerName,
            this.playerData,
            this.update ? 1 : 0
        ];
    }
};

export default UserMessages;
