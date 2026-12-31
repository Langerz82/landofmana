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

import UserMessages from './usermessage.js';
import { Types } from '../core/common.js';
import { createPlayer } from '../entity/player/playerpersistence.js';
import { hashes, recentEntries, MainConfig } from '../core/context.js';
import { G_DEBUG } from '../core/constants.js';
import protocol from '../net/protocol.js';
import Messages from '../net/message.js';

// How long a login token stays valid if the client never connects to this
// server to use it.
const LOGIN_HASH_TTL_MS = protocol.LIMITS.loginKeyTtlMs;

class UserServerLink {
    // Created at startup, before the link to the userserver is up; messages
    // sent before attach() are queued and sent once it is.
    constructor(lifecycle, server, world) {
        this.lifecycle = lifecycle;
        this.server = server;
        this.world = world;
        this.connection = null;
        this.closed = false;
        this.unsent = [];
    }

    isConnected() {
        return !!this.connection && !this.closed;
    }

    // The link to the userserver is up: authenticate (WU_GAMESERVER_INFO),
    // then send anything queued meanwhile.
    attach(connection, config) {
        const self = this;
        this.connection = connection;
        this.closed = false;

        this.connection.listen(function (message) {
            if (G_DEBUG) console.info('recv=' + JSON.stringify(message));
            const action = parseInt(message[0]);
            message.shift();

            // Shape check against the shared protocol
            // (shared/server/protocol/worlduser.js). Types it doesn't describe
            // pass through.
            const shape = protocol.check([action, ...message]);
            if (shape.known && !shape.ok) {
                console.warn(
                    'userServerLink: rejected malformed ' +
                        shape.name +
                        ' (' +
                        shape.reason +
                        '): ' +
                        JSON.stringify(message)
                );
                return;
            }

            try {
                switch (action) {
                    case Types.UserMessages.UW_LOAD_PLAYER_DATA:
                        self.handleLoadPlayerData(message);
                        return;
                    case Types.UserMessages.UW_LOAD_PLAYER_AUCTIONS:
                        self.handleLoadPlayerAuctions(message);
                        return;
                    case Types.UserMessages.UW_LOAD_PLAYER_LOOKS:
                        self.handleLoadPlayerLooks(message);
                        return;
                    case Types.UserMessages.UW_LOAD_USER_BANS:
                        self.handleLoadUserBans(message);
                        return;
                    case Types.UserMessages.UW_WORLD_SAVE:
                        self.handleWorldSave(message);
                        return;
                    case Types.UserMessages.UW_WORLD_SAVED:
                        self.lifecycle.handleWorldSaved(message[0] === 1);
                        return;
                    case Types.UserMessages.UW_WORLD_CLOSE:
                        self.handleWorldClose(message);
                        return;
                    case Types.UserMessages.UW_AUTH_FAILED:
                        self.handleAuthFailed(message);
                        return;
                    case Types.UserMessages.UW_LEADERBOARD:
                        self.handleLeaderboard(message);
                        return;
                    case Types.UserMessages.UW_LOAD_GUILDS:
                        if (self.world.guilds) self.world.guilds.load(message[0]);
                        return;
                    case Types.UserMessages.UW_PLAYER_HOLD: {
                        const lost = self.world.players.getByUsername(message[0]);
                        if (lost) lost.packetHandler.holdForRejoin();
                        return;
                    }
                    case Types.UserMessages.UW_PLAYER_REJOIN:
                        self.handlePlayerRejoin(message);
                        return;
                    case Types.UserMessages.UW_KICK_USER:
                        self.handleKickUser(message[0]);
                        return;
                    case Types.UserMessages.UW_PLAYERS_DELETED:
                        if (self.world.guilds)
                            self.world.guilds.removeDeletedPlayers(message[0]);
                        if (self.world.auction)
                            self.world.auction.removeBySellers(message[0]);
                        return;
                }
            } catch (err) {
                console.error(
                    'UserServerLink: error handling action=' +
                        action +
                        ': ' +
                        ((err && err.stack) || err)
                );
            }
        });

        this.sendWorldInfo(config);
        if (connection.sendUnsent) connection.sendUnsent();
        this.sendOldPackets();
        this.announceOnlinePlayers();
    }

    // The link came back while players were in game (app/bootstrap.js): tell
    // the userserver who is still here, so none of them can log in twice, and
    // save them. Nobody is online yet on the first connection.
    announceOnlinePlayers() {
        if (this.world.players.size === 0) return;
        for (const player of this.world.players) {
            this.sendToUserServer(
                new UserMessages.playerLoggedIn(1, player.user.name, player.name)
            );
            if (player.packetHandler.isLost) this.sendPlayerLost(player);
        }
        this.world.sendPlayerCount();
        this.world.savePlayers(true);
    }

    // The account is in game on another world (it logged in there while this
    // gameserver was cut off from the userserver).
    handleKickUser(username) {
        const player = this.world.players.getByUsername(username);
        if (!player) return;
        console.warn('userServerLink: disconnecting ' + username + ' -- in game on another world.');
        player.connection.send(new Messages.Error('USER_ALREADY_LOGGEDIN').serialize());
        player.packetHandler.leave();
    }

    // A player whose connection was lost is back before they were taken out of
    // the world: their key lets them into it as they are. Nothing is loaded, so
    // nothing is lost or doubled.
    handlePlayerRejoin([username, playerName, key]) {
        const player = this.world.players.getByUsername(username);
        const ph = player && player.packetHandler;
        if (!ph || player.name !== playerName || !ph.isLost || this.world.closing) {
            this.sendToUserServer(new UserMessages.RejoinFailed(username, playerName));
            return;
        }
        for (const [k, waiting] of hashes) if (waiting === player) hashes.delete(k);
        hashes.set(key, player);
        ph.holdForRejoin();
        this.sendPlayerReady(playerName);
    }

    sendPlayerReady(playerName) {
        this.send([
            Types.UserMessages.WU_PLAYER_LOADED,
            playerName,
            MainConfig.protocol,
            MainConfig.address,
            MainConfig.port
        ]);
    }

    sendPlayerLost(player) {
        this.sendToUserServer(new UserMessages.PlayerLost(player.user.name, player.name));
    }

    // The link closed; nothing more can be sent.
    detach() {
        this.closed = true;
    }

    sendOldPackets() {
        for (const msg of this.unsent) {
            this.connection.send(msg.serialize());
        }
        this.unsent = [];
    }

    onExit() {}

    send(message) {
        this.connection.send(message);
    }

    requestConfirmedSave() {
        this.sendToUserServer(new UserMessages.WorldSaveRequest());
    }

    handleWorldSave(msg) {
        console.info('handleWorldSave.');
        // [1]: the userserver is shutting down, so this is the last save.
        if (msg[0] === 1) this.lifecycle.prepareToClose();
        this.lifecycle.saveServer();
        // Every save message above was sent synchronously, so this arrives
        // after all of them. The userserver waits for it (and for its own
        // database writes) before telling this server to close.
        this.sendToUserServer(new UserMessages.WorldSaveDone());
    }

    // The userserver rejected this gameserver (wrong user_password in
    // config.json, or no place for another world) and is disconnecting.
    // Stop the link rather than retrying the same credentials; players can't
    // log in until the config is fixed and this server restarted.
    handleAuthFailed(msg) {
        const reason = msg && msg[0];
        this.authFailed = true;
        console.error(
            '*** USERSERVER REJECTED THIS GAMESERVER (' + reason + '). ' +
                'Check that "user_password" in gameserver/config.json matches ' +
                'the userserver\'s, then restart. Disconnecting from the userserver. ***'
        );
        this.connection.disconnect();
    }

    handleWorldClose(msg) {
        console.info('handleWorldClose.');
        this.lifecycle.safeExit();
    }

    handleLoadPlayerAuctions(msg) {
        if (G_DEBUG)
            console.info('handleLoadPlayerAuctions: ' + JSON.stringify(msg));

        if (!msg) return;

        this.world.auction.load(msg);
    }

    handleLoadPlayerLooks(msg) {
        if (G_DEBUG)
            console.info('handleLoadPlayerLooks: ' + JSON.stringify(msg));

        if (!msg) return;

        this.world.looks.load(msg);
    }

    handleLeaderboard(msg) {
        if (this.world.leaderboard) this.world.leaderboard.load(msg[0]);
    }

    handleLoadUserBans(msg) {
        if (G_DEBUG)
            console.info('handleLoadUserBans: ' + JSON.stringify(msg));

        if (!msg) return;

        if (this.world.ban) this.world.ban.loadBans(msg);
        else {
            console.warn('world ban not loaded.');
        }
    }

    handleLoadPlayerData(msg) {
        console.debug('userServerLink, handleLoadPlayerData.');

        const playerName = msg[0];
        const data = msg[1];
        const [username, key] = data[0];

        if (this.world.ban.isUserBanned(username)) {
            console.info('USER IS BANNED.');
            return;
        }
        // SECURITY: this data is a snapshot, so it must not outlive a session of
        // the same account -- used afterwards, it would bring back everything the
        // player spent or gave away in between. So: nothing is loaded for an
        // account that is in game here (or only just entered: this message may
        // have crossed with that), and a new load cancels any earlier one whose
        // key was never used. The userserver tells the client the load failed.
        if (this.world.players.hasUsername(username) || recentEntries.has(username)) {
            console.warn('handleLoadPlayerData: ' + username + ' is already in game, load refused.');
            return;
        }
        for (const [key, waiting] of hashes) {
            if (waiting.user.name === username) hashes.delete(key);
        }

        if (typeof key !== 'string' || key.length < 32) {
            // SECURITY: an empty or short key would let any client claim this
            // player (see playerconnection.js handleLoginPlayer). Needs a
            // userserver that sends a random per-login key.
            console.error(
                'handleLoadPlayerData: refusing ' + playerName +
                    ' -- the userserver sent no usable login key. Update the userserver.'
            );
            return;
        }

        if (G_DEBUG)
            console.info('handleLoadPlayerData data: ' + JSON.stringify(data));
        const player = createPlayer(this.world, this.connection, playerName, data);
        hashes.set(key, player);
        setTimeout(function () {
            if (hashes.get(key) === player) hashes.delete(key);
        }, LOGIN_HASH_TTL_MS).unref();
        this.sendPlayerReady(playerName);
    }

    sendToUserServer(msg) {
        if (this.isConnected()) this.connection.send(msg.serialize());
        else {
            this.unsent.push(msg);
            console.info(
                'userServerLink: no link to the userserver, ' + msg.constructor.name + ' queued.'
            );
        }
    }

    sendWorldInfo(config) {
        const msg = new UserMessages.ServerInfo(config, 0);
        this.sendToUserServer(msg);
    }

    sendWorldPlayerCount(count, maxCount) {
        this.sendToUserServer(
            new UserMessages.UpdatePlayerCount(count, maxCount)
        );
    }

    // `list` as the userserver will accept it. It refuses a list with one bad entry
    // whole, so such an entry is left out (protocol.repairWorldList) and logged in
    // full, to be put back by hand. `message(list)` is the message that carries it.
    _savableList(list, message) {
        const wire = message(list).serialize();
        const res = protocol.check(JSON.parse(JSON.stringify(wire)));
        if (res.ok) return list;
        const fixed = protocol.repairWorldList(wire[0], JSON.parse(JSON.stringify(list)));
        console.error('userServerLink: ' + res.name + ' -- ' + res.reason + ' -- saving with that corrected.');
        for (const entry of fixed.dropped)
            console.error('userServerLink: ' + res.name + ' -- NOT SAVED: ' + JSON.stringify(entry));
        return fixed.list;
    }

    _sendList(list, message) {
        this.sendToUserServer(message(this._savableList(list, message)));
    }

    sendAuctionsData(data) {
        this._sendList(data, (list) => new UserMessages.SavePlayerAuctions(list));
    }

    // json: the guild list (world/guildmanager.js serialize()).
    sendGuildsData(json) {
        this._sendList(JSON.parse(json), (list) => new UserMessages.SaveGuilds(JSON.stringify(list)));
    }

    sendLooksData(data) {
        this._sendList(data, (list) => new UserMessages.SavePlayerLooks(list));
    }

    sendBansData(data) {
        this._sendList(data, (list) => new UserMessages.SaveUserBans(list));
    }

    sendPlayerGold(name, gold) {
        this.sendToUserServer(new UserMessages.SendPlayerGold(name, gold));
    }

    sendPlayerLogout(player) {
        this.sendToUserServer(
            new UserMessages.playerLoggedIn(0, player.user.name, player.name)
        );
    }

    sendPlayersList(data) {
        if (G_DEBUG)
            console.info(
                'userServerLink - sendPlayersList: ' + JSON.stringify(data)
            );
        this.sendToUserServer(new UserMessages.SavePlayersList(data));
    }
}

export default UserServerLink;
