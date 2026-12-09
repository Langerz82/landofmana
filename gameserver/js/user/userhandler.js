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

/* global log, DBH, MainConfig */
import UserMessages from './usermessage.js';
import { Types } from '../common.js';
import Player from '../entity/player/player.js';
import Utils from '../utils.js';
import AppearanceData from '../data/appearancedata.js';
import Quest, { getQuestObject } from '../quest.js';
import QuestData from '../data/questdata.js';
import ItemRoom from '../items/itemroom.js';
import Inventory from '../items/inventory.js';
import Bank from '../items/bank.js';
import Equipment from '../items/equipment.js';
import { hashes } from '../main.js';
import {
    getInitAchievements,
    getSavedAchievement
} from '../world/taskhandler.js';
import { G_DEBUG } from '../constants.js';

// FIX: unlike the client-facing (CW_*) channel, which validates every packet
// against a strict Zod schema before dispatch (see format.js and
// worldhandler.js's connection.listen), messages arriving here from the
// userserver process were dispatched with no shape validation at all --
// every handler below indexes straight into `message`/`data` assuming
// specific array lengths and nesting (most sharply handleLoadPlayerData,
// which reads `data[0][1]` and hands `data[1..6]` to six other handlers
// that each assume their own shape). This is lower severity than the
// client-facing gap since the userserver is an operator-controlled process,
// not an untrusted client, but a malformed/corrupted payload (a userserver
// bug, a bad Redis record, a version mismatch between the two processes
// after a partial deploy) still threw deep inside a handler instead of
// failing cleanly at the door. This isn't a full Zod schema like format.js
// -- this channel's save-data shapes are deeply nested and specific enough
// that reimplementing them field-by-field isn't worth it for an
// operator-controlled link -- but it catches the common failure mode
// (wrong length, wrong type, missing nested array) for the handler that
// actually dereferences nested structure before any of its own handlers run.
// How long a login token stays valid if the client never connects to this
// server to use it.
const LOGIN_HASH_TTL_MS = 5 * 60 * 1000;

function isValidUserMessage(action, message) {
    switch (action) {
        case Types.UserMessages.UW_LOAD_PLAYER_DATA:
            // [playerName, [userInfo, info, quests, achievements, inv, bank, equip]]
            // -- userInfo itself is read as data[0][1] (hash) before
            // handleLoadUserInfo() even runs, so it needs its own shape check.
            return (
                Array.isArray(message) &&
                message.length === 2 &&
                typeof message[0] === 'string' &&
                Array.isArray(message[1]) &&
                message[1].length === 7 &&
                Array.isArray(message[1][0]) &&
                message[1][0].length >= 4
            );
        case Types.UserMessages.UW_LOAD_PLAYER_AUCTIONS:
        case Types.UserMessages.UW_LOAD_PLAYER_LOOKS:
        case Types.UserMessages.UW_LOAD_USER_BANS:
            return Array.isArray(message);
        case Types.UserMessages.UW_WORLD_SAVE:
        case Types.UserMessages.UW_WORLD_CLOSE:
            return true; // no payload fields are read for either.
        case Types.UserMessages.UW_LOAD_GUILDS:
            // [json] -- '' when nothing saved yet; parsed in GuildManager.load().
            return (
                Array.isArray(message) &&
                message.length === 1 &&
                typeof message[0] === 'string'
            );
        case Types.UserMessages.UW_LEADERBOARD:
            // [[[name, exp, pk, pd], ...]] -- rows are checked again in Leaderboard.load().
            return (
                Array.isArray(message) &&
                message.length === 1 &&
                Array.isArray(message[0])
            );
        default:
            return true; // unknown actions fall through untouched, same as before.
    }
}

class UserHandler {
    constructor(main, server, world, connection) {
        const self = this;

        this.main = main;
        this.server = server;
        this.world = world;
        this.connection = connection;
        this.userHandlerPackets = [];

        this.connection.listen(function (message) {
            // PERF: unconditional JSON.stringify + log of every message on
            // this connection, including full save-data payloads (items,
            // quests, achievements) on every login/save round-trip. Gated
            // behind G_DEBUG like the equivalent logging on the
            // client-facing channel.
            if (G_DEBUG) console.info('recv=' + JSON.stringify(message));
            const action = parseInt(message[0]);
            message.shift();

            if (!isValidUserMessage(action, message)) {
                console.warn(
                    'userHandler: rejected malformed message for action ' +
                        action +
                        ': ' +
                        JSON.stringify(message)
                );
                return;
            }

            // FIX: wrapped the dispatch in try/catch, mirroring
            // packets/packethandler.js's identical fix. isValidUserMessage()
            // above only shape-checks a subset of actions (e.g.
            // UW_LOAD_PLAYER_AUCTIONS/LOOKS/BANS are only checked with
            // Array.isArray, not their full expected shape) -- if a handler
            // throws for a reason that shallow check misses, the exception
            // would otherwise escape this socket listener uncaught. Lower
            // severity than the client-facing channel since this is the
            // operator-controlled userserver link, not an untrusted client,
            // but the same containment that was applied there was never
            // mirrored here.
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

        this.sendOldPackets();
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

    handleWorldSave(msg) {
        console.info('handleWorldSave.');
        //this.world.save();
        this.main.saveServer();
    }

    // The userserver rejected this gameserver (wrong user_password in
    // config.json, or it took too long to authenticate) and is disconnecting.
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
        this.main.safe_exit();
    }

    handleLoadPlayerAuctions(msg) {
        // PERF: this and the JSON.stringify logs in every other handler
        // below run once per login/save round-trip and can serialize a
        // player's entire save blob (items, quests, achievements). Gated
        // behind G_DEBUG like the dispatch-level log above.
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
        // FIX: data[0] is [username, hash, gems, looks, ...] (see
        // handleLoadUserInfo) -- [1] is the login hash, so this ban check
        // never matched anyone.
        const username = data[0][0];

        if (this.world.ban.isUserBanned(username)) {
            console.info('USER IS BANNED.');
            return;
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
        console.info('player hash: ' + player.hash);
        // FIX: was `hashes[player.hash] = player` -- a plain bracket
        // property assignment on a Map instance instead of hashes.set().
        // The property write "worked" (Map is still a regular object you
        // can bolt properties onto) but nothing downstream could ever
        // remove it that way -- worldhandler.js's consuming side read it
        // back with hasOwnProperty()/bracket access too (see the matching
        // fix there), and neither side ever called hashes.delete(), so
        // every single login permanently leaked one entry into `hashes`
        // for the life of the process. Using the real Map API here (paired
        // with the .delete() added in worldhandler.js's handleLoginPlayer)
        // lets the one-time login hash actually get cleaned up once it's
        // been consumed.
        hashes.set(player.hash, player);
        // FIX (16): the token was only removed when the client connected
        // here; a client that loaded but never connected leaked the whole
        // Player for the life of the process. Expire unused tokens.
        const loginHash = player.hash;
        const loadedPlayer = player;
        setTimeout(function () {
            if (hashes.get(loginHash) === loadedPlayer) hashes.delete(loginHash);
        }, LOGIN_HASH_TTL_MS).unref();
        this.player = null;
        // FIX: this used to omit playerName, so the userserver's
        // WorldHandler.handlePlayerLoaded (userserver/js/worldhandler.js)
        // had no way to know which pending login this response belonged
        // to -- it fell back to a shared `this.user` field that a second,
        // concurrent login could already have overwritten, routing the
        // "world ready" reply to the wrong client. Including playerName
        // lets that handler look up the correct pending login instead.
        this.send([
            Types.UserMessages.WU_PLAYER_LOADED,
            playerName,
            MainConfig.protocol,
            MainConfig.address,
            MainConfig.port
        ]);
    }

    // NOTE: `player` was a bare (undeclared) assignment in the original CommonJS
    // source, which created an implicit global there; declared with `var` here
    // since ES modules are always strict mode and forbid implicit globals.
    handleLoadUserInfo(playerName, msg) {
        if (G_DEBUG)
            console.info('handleLoadUserInfo: ' + JSON.stringify(msg));

        const username = msg[0],
            hash = msg[1],
            gems = parseInt(msg[2]),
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
        const len = AppearanceData.Data.length;
        user.looks = Utils.Base64ToBinArray(looks, len);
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
        // NOTE: was `player.worldHandler = user.worldHandler;` -- `user`
        // (built just above) never has a `.worldHandler` property set on
        // it anywhere (only `.userHandler`), so this always assigned
        // `undefined`. Nothing ever reads `player.worldHandler` either --
        // the real save path is `player.connection.worldHandler`
        // (entity/player.js's save(), populated by `conn.worldHandler = wh`
        // in main.js), a completely separate field. Removed as dead code
        // rather than "fixed", since there's nothing for it to actually do.
        this.player = player;

        this.loadedPlayer = true;
    }

    handleLoadPlayerInfo(msg) {
        if (G_DEBUG)
            console.info('handleLoadPlayerInfo: ' + JSON.stringify(msg));
        const player = this.player;
        //console.info(msg.toString());
        const data_player = {
            name: msg[0],
            map: msg[1].split(','),
            stats: msg[2].split(','),
            exps: msg[3].split(','),
            // REFACTOR: userserver now sends gold_0/gold_1 as two flat
            // elements (msg[4], msg[5]) instead of a CSV string or a nested
            // [gold0, gold1] array -- see the REFACTOR comment on
            // AccountLogic.loadPlayerInfo()/savePlayerInfo()
            // (userserver/js/accountlogic.js) for the full trail. Wrapped
            // into a small array here purely for fillPlayerInfo()'s
            // convenience (player.js reads db_player.gold[0]/[1]); nothing
            // left to split. Every field below is shifted one index later
            // than before to make room for the extra top-level element.
            gold: [msg[4], msg[5]],
            skills: msg[6].split(','),
            pStats: msg[7].split(','),
            sprites: msg[8].split(','),
            colors: msg[9].split(','),
            shortcuts: msg[10],
            completeQuests: msg[11]
        };

        if (G_DEBUG)
            console.info(
                'shortcuts: ' + JSON.stringify(data_player.shortcuts)
            );
        // PERF: was unconditional -- missed in an earlier pass over this
        // file's other JSON.stringify logging. Gated behind G_DEBUG like
        // the shortcuts log right above it.
        if (G_DEBUG)
            console.info(
                'completeQuests: ' + JSON.stringify(data_player.completeQuests)
            );

        // FIX: both JSON.parse calls below used to run unguarded -- unlike
        // handleLoadPlayerQuests()/handleLoadPlayerItems() further down in
        // this same file, which already wrap their equivalent parse in
        // try/catch specifically because a malformed/corrupted payload
        // (userserver bug, bad Redis record, version mismatch after a
        // partial deploy) would otherwise throw synchronously inside this
        // connection's message listener. Matching that same pattern here:
        // on failure, log and leave the field as its raw (unparsed) value
        // rather than crash the whole load.
        if (data_player.shortcuts) {
            try {
                data_player.shortcuts = JSON.parse(data_player.shortcuts);
            } catch (err) {
                console.warn(
                    'handleLoadPlayerInfo: failed to parse shortcuts: ' +
                        err.stack
                );
            }
        }

        if (data_player.completeQuests) {
            try {
                data_player.completeQuests = JSON.parse(
                    data_player.completeQuests
                );
            } catch (err) {
                console.warn(
                    'handleLoadPlayerInfo: failed to parse completeQuests: ' +
                        err.stack
                );
            }
        }

        player.fillPlayerInfo(data_player);
    }

    // NOTE: `dataJSON` was a bare (undeclared) assignment in the original
    // CommonJS source, which created an implicit global there; declared with
    // `var` here since ES modules are always strict mode and forbid implicit
    // globals.
    //
    // NOTE: `msg` here looks like it should be the raw JS array
    // loadPlayerDataQuests() built on the save side (worldhandler.js:
    // `quests.push(quest.toArray().join(','))`), which would make this
    // JSON.parse(msg) look wrong -- but it's correct. Confirmed by reading
    // userserver/js/worldhandler.js's handleSavePlayerData(), which does
    // `DBH.saveQuests(playerName, JSON.stringify(data[2]), ...)` before
    // persisting to Redis, and userserver/js/redis.js's loadQuests() returns
    // that same JSON string back verbatim via `hget`. So by the time this
    // handler sees `msg`, it really is a JSON-encoded string (an array of
    // comma-joined quest-field strings), and JSON.parse + the per-record
    // .split(',') below is the correct way to unpack it.
    handleLoadPlayerQuests(msg) {
        if (G_DEBUG)
            console.info('handleLoadPlayerQuests: ' + JSON.stringify(msg));
        const player = this.player;

        // PERF: duplicate of the JSON.stringify log right above (same
        // `msg`) -- also gated behind G_DEBUG.
        if (G_DEBUG) console.info('msg=' + msg);
        try {
            const dataJSON = JSON.parse(msg);
            for (let i = 0; i < dataJSON.length; i++) {
                const questData = dataJSON[i].split(',');
                if (questData) {
                    // PERF: runs once per saved quest in this loop.
                    if (G_DEBUG) console.info(JSON.stringify(questData));
                    const quest = new Quest(questData.splice(0, 7));
                    if (questData.length > 0)
                        quest.object = getQuestObject(questData.splice(0, 6));
                    if (questData.length > 0)
                        quest.object2 = getQuestObject(questData.splice(0, 6));
                    quest.data = QuestData.Data.hasOwnProperty(quest.id)
                        ? QuestData.Data[quest.id]
                        : null;
                    player.quests.quests.push(quest);
                }
            }
        } catch (err) {
            console.warn(err.stack);
        }
    }

    handleLoadPlayerAchievements(msg) {
        if (G_DEBUG)
            console.info(
                'handleLoadPlayerAchievements: ' + JSON.stringify(msg)
            );
        const player = this.player;

        const achievements = getInitAchievements();
        const rec = msg.split(',');
        const len = ~~(rec.length / 3);
        for (let i = 0; i < len; ++i) {
            const achievement = getSavedAchievement(rec.splice(0, 3));
            player.achievements.push(achievement);
        }
        for (let i = len; i < achievements.length; ++i) {
            player.achievements.push(achievements[i]);
        }
    }

    // NOTE: `dataJSON` was a bare (undeclared) assignment in the original
    // CommonJS source, which created an implicit global there; declared with
    // `var` here since ES modules are always strict mode and forbid implicit
    // globals.
    handleLoadPlayerItems(type, msg) {
        if (G_DEBUG)
            console.info('handleLoadPlayerItems: ' + JSON.stringify(msg));
        const player = this.player;
        const items = [];

        // PERF: was unconditional -- missed in an earlier pass over this
        // file's logging.
        if (G_DEBUG) console.info('getItems - data=' + msg);
        // FIX: this JSON.parse(msg) used to run unguarded, unlike the
        // near-identical handleLoadPlayerQuests() above (which wraps the
        // same parse-then-loop shape in try/catch and logs a warning on
        // failure). A malformed/corrupted item payload from the userserver
        // threw synchronously here, inside the connection's message
        // handler -- caught only by main.js's process-wide
        // uncaughtException handler, leaving the player session half
        // loaded with no clean recovery path. Matching the quests handler's
        // pattern: on failure, log and fall back to an empty item list
        // (items stays []) so the inventory/bank/equipment store below is
        // still constructed, just empty, instead of crashing.
        try {
            const dataJSON = JSON.parse(msg);
            for (const itemData of dataJSON) {
                if (itemData) {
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
            }
        } catch (err) {
            console.warn(err.stack);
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
        if (this.connection) this.connection.send(msg.serialize());
        else {
            this.userHandlerPackets.push(msg);
            console.info(
                'userHandler: sendToUserServer called without connection being set: ' +
                    JSON.stringify(msg.serialize())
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
