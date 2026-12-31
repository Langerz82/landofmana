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
import { unpack } from '../../shared/js/packets.js';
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

    // By field (shared/js/packets.js).
    read(type, data) {
        return unpack(type, data);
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
    onServerError({ text }) {
        this.disconnectReason = lang.data[text] || text;
        this.showError(this.disconnectReason);
    }

    onSpawn(spawn) {
        const { id, type, kind, map: mapIndex, x, y } = spawn;
        const name = spawn.name || null;

        // currentMap.mapLoaded, not currentMap.ready, which is a method.
        if (
            !game.currentMap.mapLoaded ||
            game.currentMap.mapIndex !== mapIndex ||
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
            item.orientation = spawn.orientation;
            item.count = spawn.count;
            item.setPosition(x, y);
            this.callbacks.onSpawnItem(spawn, item);
        } else {
            const entity = EntityFactory.createEntity(
                type,
                kind,
                id,
                mapIndex,
                name,
                spawn.level
            );
            entity.setPosition(x, y);
            this.callbacks.onSpawnCharacter(spawn, entity);
        }
    }
}

installGameClientSend(GameClient.prototype);
