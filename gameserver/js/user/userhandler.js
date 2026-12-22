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
import Player from '../entity/player/player.js';
import Utils from '../core/utils.js';
import AppearanceData from '../data/appearancedata.js';
import Quest, { getQuestObject } from '../quests/quest.js';
import QuestData from '../data/questdata.js';
import ItemRoom from '../items/itemroom.js';
import Inventory from '../items/inventory.js';
import Bank from '../items/bank.js';
import Equipment from '../items/equipment.js';
import { hashes, players, recentEntries, MainConfig } from '../core/context.js';
import {
    getInitAchievements,
    getSavedAchievement
} from '../world/taskhandler.js';
import { toAchievementTotal } from '../../shared/js/achievementtotals.js';
import { G_DEBUG } from '../core/constants.js';
import protocol from '../net/protocol.js';
import Messages from '../net/message.js';

// The userserver sends saved game data as JSON objects with named fields
// (userserver database/redis/storageformat.js). The loaders below still
// work with positional arrays, so this turns { a, b, c } into [a, b, c] in
// the given order, stopping at the first missing name -- a record saved
// before a field existed (e.g. only 4 exps) keeps its shorter length, which
// playerpersistence.js already handles.
const fieldsOf = (obj, names) => {
    const out = [];
    if (!obj || typeof obj !== 'object') return out;
    for (const name of names) {
        if (!Object.prototype.hasOwnProperty.call(obj, name)) break;
        out.push(obj[name]);
    }
    return out;
};

const MAP_FIELDS = ['mapIndex', 'x', 'y', 'orientation'];
const STAT_FIELDS = ['attack', 'defense', 'health', 'energy', 'luck', 'free'];
const EXP_FIELDS = ['base', 'attack', 'defense', 'move', 'sword', 'bow', 'hammer', 'axe', 'logging', 'mining'];
const PSTAT_FIELDS = ['pvpKills', 'pvpDeaths'];
const SPRITE_FIELDS = ['armor', 'weapon', 'archerArmor', 'archerWeapon'];
const QUEST_FIELDS = ['id', 'type', 'npcQuestId', 'count', 'status', 'data1', 'data2'];
const QUEST_OBJECT_FIELDS = ['type', 'kind', 'count', 'chance', 'minLevel', 'maxLevel'];
const ITEM_FIELDS = ['slot', 'kind', 'count', 'durability', 'durabilityMax', 'experience'];

// How long a login token stays valid if the client never connects to this
// server to use it.
const LOGIN_HASH_TTL_MS = protocol.LIMITS.loginKeyTtlMs;

class UserHandler {
    // Created at startup, before the link to the userserver is up; messages
    // sent before attach() are queued and sent once it is.
    constructor(lifecycle, server, world) {
        this.lifecycle = lifecycle;
        this.server = server;
        this.world = world;
        this.connection = null;
        this.closed = false;
        this.userHandlerPackets = [];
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
            // (shared/server/protocol/worlduser.js). Types it doesn't
            // describe pass through, as before.
            const shape = protocol.check([action, ...message]);
            if (shape.known && !shape.ok) {
                console.warn(
                    'userHandler: rejected malformed ' +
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
                        const lost = players.get(message[0]);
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
                    'UserHandler: error handling action=' +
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
        if (players.size === 0) return;
        for (const player of players.values()) {
            this.sendToUserServer(
                new UserMessages.playerLoggedIn(1, player.user.name, player.name)
            );
            if (player.packetHandler.isLost) this.sendPlayerLost(player);
        }
        this.sendWorldPlayerCount(this.world.players.length, this.world.maxPlayers);
        this.world.savePlayers(true);
    }

    // The account is in game on another world (it logged in there while this
    // gameserver was cut off from the userserver).
    handleKickUser(username) {
        const player = players.get(username);
        if (!player) return;
        console.warn('userHandler: disconnecting ' + username + ' -- in game on another world.');
        player.connection.send(new Messages.Error('USER_ALREADY_LOGGEDIN').serialize());
        player.packetHandler.leave();
    }

    // A player whose connection was lost is back before they were taken out of
    // the world: their key lets them into it as they are. Nothing is loaded, so
    // nothing is lost or doubled.
    handlePlayerRejoin([username, playerName, key]) {
        const player = players.get(username);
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
        for (const msg of this.userHandlerPackets) {
            this.connection.send(msg.serialize());
        }
        this.userHandlerPackets = [];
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
        console.info('userHandler, handleLoadPlayerData.');

        const playerName = msg[0];
        const data = msg[1];
        const username = data[0][0];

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
        if (players.has(username) || recentEntries.has(username)) {
            console.warn('handleLoadPlayerData: ' + username + ' is already in game, load refused.');
            return;
        }
        for (const [key, waiting] of hashes) {
            if (waiting.user.name === username) hashes.delete(key);
        }

        if (G_DEBUG)
            console.info('handleLoadPlayerData data: ' + JSON.stringify(data));
        this.handleLoadUserInfo(playerName, data[0]);
        this.handleLoadPlayerInfo(data[1]);
        this.handleLoadPlayerQuests(data[2]);
        this.handleLoadPlayerAchievements(data[3]);
        this.handleLoadPlayerItems(0, data[4]);
        this.handleLoadPlayerItems(1, data[5]);
        this.handleLoadPlayerItems(2, data[6]);

        const player = this.player;
        if (typeof player.hash !== 'string' || player.hash.length < 32) {
            // SECURITY: an empty or short key would let any client claim this
            // player (see worldhandler.js handleLoginPlayer). Needs a
            // userserver that sends a random per-login key.
            console.error(
                'handleLoadPlayerData: refusing ' + playerName +
                    ' -- the userserver sent no usable login key. Update the userserver.'
            );
            this.player = null;
            return;
        }
        hashes.set(player.hash, player);
        const loginHash = player.hash;
        const loadedPlayer = player;
        setTimeout(function () {
            if (hashes.get(loginHash) === loadedPlayer) hashes.delete(loginHash);
        }, LOGIN_HASH_TTL_MS).unref();
        this.player = null;
        this.sendPlayerReady(playerName);
    }

    handleLoadUserInfo(playerName, msg) {
        if (G_DEBUG)
            console.info('handleLoadUserInfo: ' + JSON.stringify(msg));

        const username = msg[0],
            hash = msg[1],
            // (never NaN: the userserver refuses a save without a number here)
            gems = parseInt(msg[2], 10) || 0,
            looks = msg[3],
            // ADMIN: 5th userInfo element, the account-level "admin" flag
            // from Redis (u:<username> admin=1), normalized to 0/1 by the
            // userserver. Missing (older userserver) = not an admin.
            admin = parseInt(msg[4], 10) === 1;

        const conn = this.connection;
        const user = {};
        user.hashChallenge = conn.hash;
        user.world = this.world;
        user.conn = conn;
        user.userHandler = this;

        this.server.enterWorld(conn);

        user.gems = gems;
        user.admin = admin;
        // The userserver passes the account's looks through as stored; the
        // starter looks are always owned (a new account arrives with none).
        user.looks = Utils.Base64ToBinArray(looks || '', AppearanceData.Data.length);
        for (const index of AppearanceData.STARTER_LOOKS) user.looks[index] = 1;
        user.name = username;

        const player = new Player(this.world, user, conn);
        this.world.playerCallback.setCallbacks(player);

        player.name = playerName;
        player.hash = hash;
        // ADMIN: unlocks the admin chat commands (packets/admincommands.js),
        // and makes this player untouchable by mobs and unable to attack
        // (see mobaggro.js, mobai.js, player.js onDamage, combathandler.js
        // canAttackTarget, skillactionhandler.js).
        player.isAdmin = admin;
        // the account's admin rights; isAdmin above is whether admin mode is active, which an admin can
        // switch off and on for the session with "/setadmin off|on" (packets/admincommands.js)
        player.isAdminAccount = admin;
        if (admin) console.info('ADMIN logged in: ' + username + ' / ' + playerName);
        player.loaded = 0;
        this.player = player;

        this.loadedPlayer = true;
    }

    handleLoadPlayerInfo(msg) {
        if (G_DEBUG)
            console.info('handleLoadPlayerInfo: ' + JSON.stringify(msg));
        const player = this.player;
        // msg: the player object (userserver DatabaseLogic.loadPlayerInfo()).
        const info = msg || {};
        const data_player = {
            name: info.name,
            map: fieldsOf(info.map, MAP_FIELDS),
            stats: fieldsOf(info.stats, STAT_FIELDS),
            exps: fieldsOf(info.exps, EXP_FIELDS),
            // [own gold, account's shared bank gold] -- playerpersistence.js
            // reads db_player.gold[0]/[1].
            gold: [info.gold, info.bankGold],
            skills: Array.isArray(info.skills) ? info.skills.slice() : [],
            pStats: fieldsOf(info.pStats, PSTAT_FIELDS),
            sprites: fieldsOf(info.sprites, SPRITE_FIELDS),
            colors: Array.isArray(info.colors) ? info.colors.slice() : [],
            shortcuts: info.shortcuts || {},
            completeQuests: info.completeQuests || {}
        };

        if (G_DEBUG)
            console.info(
                'shortcuts: ' + JSON.stringify(data_player.shortcuts)
            );
        if (G_DEBUG)
            console.info(
                'completeQuests: ' + JSON.stringify(data_player.completeQuests)
            );

        player.fillPlayerInfo(data_player);
        // Today's daily tasks, or a new day's (world/dailytasks.js) -- after
        // fillPlayerInfo, which sets the level they are sized for.
        player.daily.load(info.daily || null);
        // Set by the userserver only for a character that was just created
        // (worldhandler.js handleCreatePlayerInfo); never saved back.
        player.isNewCharacter = info.created === 1;
    }

    // msg: array of quest objects { id, type, npcQuestId, count, status,
    // data1, data2, object?, object2? } (userserver loadQuests()).
    handleLoadPlayerQuests(msg) {
        if (G_DEBUG)
            console.info('handleLoadPlayerQuests: ' + JSON.stringify(msg));
        const player = this.player;

        for (const rec of Array.isArray(msg) ? msg : []) {
            try {
                if (!rec || typeof rec !== 'object') continue;
                const quest = new Quest(fieldsOf(rec, QUEST_FIELDS));
                if (rec.object)
                    quest.object = getQuestObject(fieldsOf(rec.object, QUEST_OBJECT_FIELDS));
                if (rec.object2)
                    quest.object2 = getQuestObject(fieldsOf(rec.object2, QUEST_OBJECT_FIELDS));
                quest.data = Object.hasOwn(QuestData.Data, quest.id)
                    ? QuestData.Data[quest.id]
                    : null;
                player.quests.quests.push(quest);
            } catch (err) {
                console.warn(err.stack);
            }
        }
    }

    handleLoadPlayerAchievements(msg) {
        if (G_DEBUG)
            console.info(
                'handleLoadPlayerAchievements: ' + JSON.stringify(msg)
            );
        const player = this.player;

        // msg: array of { index, total, xpPaid } (running totals and the XP
        // given so far). Older records ({ index, total }, { index, rank,
        // count }) are filled in (shared/js/achievementtotals.js).
        const achievements = getInitAchievements();
        const saved = (Array.isArray(msg) ? msg : [])
            .map(toAchievementTotal)
            .filter((a) => a && a.index < achievements.length);
        // One per achievement, in order; any the save doesn't have start at 0.
        for (const a of saved) {
            achievements[a.index] = getSavedAchievement([a.index, a.total, a.xpPaid]);
        }
        for (const achievement of achievements) {
            player.achievements.push(achievement);
        }
    }

    handleLoadPlayerItems(type, msg) {
        if (G_DEBUG)
            console.info('handleLoadPlayerItems: ' + JSON.stringify(msg));
        const player = this.player;
        const items = [];

        // msg: array of { slot, kind, count, durability, durabilityMax,
        // experience }.
        for (const rec of Array.isArray(msg) ? msg : []) {
            if (!rec || typeof rec !== 'object') continue;
            const itemData = fieldsOf(rec, ITEM_FIELDS);
            const item = new ItemRoom([
                parseInt(itemData[1]),
                parseInt(itemData[2]),
                parseInt(itemData[3]),
                parseInt(itemData[4]),
                parseInt(itemData[5])
            ]);
            item.slot = parseInt(itemData[0]);
            items.push(item);
        }
        let storeType = null;
        if (type === 0) {
            player.items.inventory = new Inventory(player, 30, items);
            storeType = player.items.inventory;
        } else if (type === 1) {
            player.items.bank = new Bank(player, 96, items);
            storeType = player.items.bank;
        } else if (type === 2) {
            player.items.equipment = new Equipment(player, 5, items);
            storeType = player.items.equipment;
            player.items.equipment.setItem = function (index, item) {
                const res = player.items.equipment._setItem(index, item);
                player.setRange();
                return res;
            };
        }
        player.items.itemStore[type] = storeType;
    }

    sendToUserServer(msg) {
        if (this.isConnected()) this.connection.send(msg.serialize());
        else {
            this.userHandlerPackets.push(msg);
            console.info(
                'userHandler: no link to the userserver, ' + msg.constructor.name + ' queued.'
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

    sendAuctionsData(data) {
        this.sendToUserServer(new UserMessages.SavePlayerAuctions(data));
    }

    sendGuildsData(json) {
        this.sendToUserServer(new UserMessages.SaveGuilds(json));
    }

    sendLooksData(data) {
        this.sendToUserServer(new UserMessages.SavePlayerLooks(data));
    }

    sendBansData(data) {
        this.sendToUserServer(new UserMessages.SaveUserBans(data));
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
                'userHandler - sendPlayersList: ' + JSON.stringify(data)
            );
        this.sendToUserServer(new UserMessages.SavePlayersList(data));
    }
}

export default UserHandler;
