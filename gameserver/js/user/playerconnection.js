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

import { check as formatCheck } from '../net/format.js';
import UserMessages from './usermessage.js';
import Messages from '../net/message.js';
import { pack } from '../../shared/js/packets.js';
import PacketHandler from '../packets/packethandler.js';
import { Types } from '../core/common.js';
import { playerSaveData } from '../entity/player/playerpersistence.js';
import { hashes, recentEntries } from '../core/context.js';
import protocol from '../net/protocol.js';
import { G_DEBUG } from '../core/constants.js';
import { handleClientDataPacket } from '../net/clientdata.js';

// See userserverlink.js handleLoadPlayerData.
const RECENT_ENTRY_MS = 1000;

// SECURITY: a client's packets are limited once it is logged in (packethandler.js).
// Before that it has a hello, a login and the time to send, and at most the
// shared files one by one (MAX_REQUESTS in net/clientdata.js).
const MAX_PACKETS_BEFORE_LOGIN = 250;

class PlayerConnection {
    // userServer: the link to the userserver (user/userserverlink.js).
    constructor(userServer, connection) {
        const self = this;

        this.userServer = userServer;
        this.connection = connection;

        // SECURITY: a connection that never logs in is closed, as there are
        // only so many connection ids. A login key is no good after this long
        // anyway.
        this.loginTimer = setTimeout(() => {
            if (this.connection.isClosed) return;
            console.info('playerConnection: no login on connection ' + this.connection.id + ', closing it.');
            this.connection.disconnect();
        }, protocol.LIMITS.loginKeyTtlMs);
        this.loginTimer.unref();

        let packets = 0;
        this.connection.listen(function (message) {
            // (more may still come in before it has closed)
            if (++packets > MAX_PACKETS_BEFORE_LOGIN) {
                if (packets === MAX_PACKETS_BEFORE_LOGIN + 1) {
                    console.warn('playerConnection: too many packets before a login on connection ' + self.connection.id + ', closing it.');
                    self.connection.disconnect();
                }
                return;
            }
            if (G_DEBUG) console.info('recv=' + JSON.stringify(message));
            const action = parseInt(message[0]);

            if (action)
                if (!formatCheck(message)) {
                    self.connection.close(
                        'Invalid ' +
                            Types.getMessageTypeAsString(action) +
                            ' message format: ' +
                            message
                    );
                    return;
                }
            message.shift();

            try {
                if (action === Types.Messages.CW_LOGIN_PLAYER) {
                    self.handleLoginPlayer(message);
                    return;
                }
                // the client's hello (sent just before its login): the game
                // server pushes its shared data and maps if the client's differ
                if (action === Types.Messages.CW_CLIENTDATA) {
                    handleClientDataPacket(self.connection, message);
                    return;
                }
            } catch (err) {
                console.error(
                    'PlayerConnection: error handling action=' +
                        action +
                        ': ' +
                        ((err && err.stack) || err)
                );
            }
        });
    }

    onExit() {}

    sendPlayer(message) {
        this.connection.send(message);
    }

    sendPlayerMessage(msg) {
        this.connection.send(pack(msg.serialize()));
    }

    handleLoginPlayer(msg) {
        // (not the key: it lets whoever has it in)
        console.info('playerConnection, handleLoginPlayer: ' + msg[0]);
        const playerName = msg[0],
            playerHash = msg[1];

        // The client can be gone before its login packet is unpacked. Its close
        // handler has already run, so the player would stay in the world, and
        // the account 'already logged in', until a restart.
        if (this.connection.isClosed) return;

        let player = null;
        // SECURITY: never match an empty key, and the key must belong to the
        // player the client names.
        if (
            typeof playerHash === 'string' &&
            playerHash.length >= 32 &&
            hashes.has(playerHash) &&
            hashes.get(playerHash).name === playerName
        ) {
            player = hashes.get(playerHash);
            hashes.delete(playerHash);
        }

        if (!player) {
            console.info('player hash does not exist.');
            this.connection.disconnect();
            return;
        }

        const username = player.user.name;
        const world = player.world;
        // Back in a world they never left (userserverlink.js handlePlayerRejoin()).
        const rejoining = world.players.getByUsername(username) === player && player.packetHandler.isLost;
        if (world.players.hasUsername(username) && !rejoining) {
            console.info('player user is already logged in.');
            this.sendPlayerMessage(new Messages.Error('USER_ALREADY_LOGGEDIN'));
            this.connection.disconnect();
            return;
        }

        if (world.ban.isUserBanned(username)) {
            console.info('player user is banned from server.');
            this.sendPlayerMessage(new Messages.Error('USER_BANNED'));
            this.connection.disconnect();
            return;
        }

        if (world.closing) {
            console.info('handleLoginPlayer: shutting down, refusing ' + username);
            this.sendPlayerMessage(new Messages.Error('CONNECT_ERROR'));
            this.connection.disconnect();
            return;
        }
        // "nb_players_per_world" in config.json. Admins can always get in.
        if (!rejoining && world.maxPlayers > 0 && world.players.size >= world.maxPlayers && !player.isAdminAccount) {
            console.info('handleLoginPlayer: world is full, refusing ' + username);
            this.sendPlayerMessage(new Messages.Error('CONNECT_ERROR'));
            this.connection.disconnect();
            return;
        }

        clearTimeout(this.loginTimer);
        if (rejoining) {
            console.info('handleLoginPlayer: ' + username + ' is back.');
            player.packetHandler.handOver();
            player.rejoin(this.connection, (p) => new PacketHandler(p));
            this.sendToUserServer(new UserMessages.playerLoggedIn(1, username, playerName));
            return;
        }
        const enteredAt = Date.now();
        recentEntries.set(username, enteredAt);
        setTimeout(() => {
            if (recentEntries.get(username) === enteredAt) recentEntries.delete(username);
        }, RECENT_ENTRY_MS).unref();

        // Read before start(): guildmanager clears the flag.
        const isNewCharacter = !!player.isNewCharacter;

        player.setConnection(this.connection);
        player.packetHandler = new PacketHandler(player);
        player.packetHandler.loadedPlayer = true;
        world.addPlayer(player);
        world.left.restore(player);
        player.start();

        this.sendToUserServer(
            new UserMessages.playerLoggedIn(1, player.user.name, playerName)
        );

        if (isNewCharacter) {
            // Listings left by a deleted character of the same name (this world
            // was offline when it was deleted), as guildmanager.js does for guilds.
            world.auction.removeBySellers([playerName]);
            player.save(true);
        }
    }

    sendToUserServer(msg) {
        // Queued while the link is down, and sent if it comes back.
        this.userServer.sendToUserServer(msg);
    }

    // Sends a player's data to be saved. `update`: they are still in game.
    // An error here must not stop what the save is part of: the other players'
    // saves, or this one leaving the world.
    savePlayer(player, update) {
        console.debug('playerConnection - savePlayer, name:' + player.name);
        try {
            this.sendToUserServer(this._checkedSave(player, update));
        } catch (err) {
            console.error(
                'playerConnection - savePlayer failed for ' +
                    player.name +
                    ': ' +
                    ((err && err.stack) || err)
            );
        }
    }

    // The save as the userserver will read it, with anything it would refuse put
    // right first (protocol.repairPlayerSave): a refused save would leave the
    // player's data as it was at login.
    _checkedSave(player, update) {
        const msg = new UserMessages.SavePlayerData(player.name, playerSaveData(player), update);
        const wire = JSON.parse(JSON.stringify(msg.serialize()));
        const res = protocol.check(wire);
        if (!res.ok) {
            console.error('savePlayer: ' + wire[1] + ' -- ' + res.reason + ' -- saving with that corrected.');
            protocol.repairPlayerSave(wire[2]);
        }
        return new UserMessages.SavePlayerData(wire[1], wire[2], wire[3] === 1);
    }
}

export default PlayerConnection;
