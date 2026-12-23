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

// The connection to the game server (net/connection.js): the login handshake,
// and turning WC_SPAWN into entities. What the other messages do is in
// `callbacks` (clientcallback/); which one handles which message is in
// gamemessages.js.
import Connection from '../net/connection.js';
import checkVersion from '../net/version.js';
import GAME_MESSAGES from './gamemessages.js';
import ClientCallbacks from '../clientcallback/clientcallbacks.js';
import EntityFactory from '../entity/entityfactory.js';
import { sendHello as sendClientDataHello } from '../net/clientdata.js';
import { game } from '../context.js';
import Types from '../../shared/js/gametypes.js';
import lang from '../data/langdata.js';
// The sendXxx() methods, added to GameClient.prototype below.
import { installGameClientSend } from './gameclientsend.js';

export default class GameClient extends Connection {
    constructor() {
        super(GAME_MESSAGES);
        this.callbacks = new ClientCallbacks(this);
    }

    // playername, hash: the login the user server gave us (UC_WORLD_READY).
    connect(url, playername, hash) {
        this.login = { playername, hash };
        this.open(url);
    }

    onConnected() {
        // our shared data version, before the login: the game server pushes its
        // files if they're another version (clientdata.js)
        sendClientDataHello(this);
        this.sendLoginPlayer(this.login.playername, this.login.hash);
        this.sendSyncTime(Date.now());
    }

    connectErrorText() {
        return lang.data['DISCONNECT_LOST'];
    }

    onVersion(data) {
        checkVersion(data[0]);
    }

    // WC_ERROR: a shared/data/lang.json key ('USER_BANNED', ...), or plain text
    // from an older game server. The server closes the connection right after
    // each one, so it's also kept as the reason for that.
    onServerError(data) {
        this.disconnectReason = lang.data[data[0]] || data[0];
        this.showError(this.disconnectReason);
    }

    onSpawn(data) {
        const id = parseInt(data[0]),
            type = parseInt(data[1]),
            kind = parseInt(data[2]),
            name = data[3].length > 0 ? data[3] : null,
            mapIndex = parseInt(data[4]),
            x = parseInt(data[5]),
            y = parseInt(data[6]);

        // FIX: `currentMap.ready` is a method (registers a ready callback), not a
        // boolean, so `!game.currentMap.ready` was always false and this "don't spawn
        // before the map is ready" guard never fired; use the actual boolean flag, as
        // every other readiness check in the codebase does (see game.js/renderer.js)
        if (
            !game.currentMap.mapLoaded ||
            game.currentMap.mapIndex !== parseInt(mapIndex) ||
            id === game.player.id
        )
            return;

        // If Entity exists just re-create it.
        if (game.entityIdExists(id)) {
            const entity = game.getEntityById(id);
            game.removeEntity(entity);
        }

        if (
            type === Types.EntityTypes.ITEM ||
            type === Types.EntityTypes.ITEMLOOT
        ) {
            const item = EntityFactory.createEntity(
                type,
                kind,
                id,
                mapIndex,
                name
            );
            item.orientation = parseInt(data[7]);
            item.count = parseInt(data[8]);
            item.setPosition(x, y);
            this.callbacks.onSpawnItem(data, item); // from 8
        } else {
            const level = parseInt(data[8]);
            const entity = EntityFactory.createEntity(
                type,
                kind,
                id,
                mapIndex,
                name,
                level
            );
            entity.setPosition(x, y);
            this.callbacks.onSpawnCharacter(data, entity); // from 6
        }
    }
}

installGameClientSend(GameClient.prototype);
