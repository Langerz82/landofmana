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

import { toSavedPosition } from '../map/mapgroup.js';
import { check as formatCheck } from '../net/format.js';
import UserMessages from './usermessage.js';
import Messages from '../net/message.js';
import PacketHandler from '../packets/packethandler.js';
import { Types } from '../core/common.js';
import Utils from '../core/utils.js';
import { hashes, players, recentEntries } from '../core/context.js';
import protocol from '../net/protocol.js';
import { G_DEBUG } from '../core/constants.js';
import { handleClientDataPacket } from '../net/clientdata.js';

// See userhandler.js handleLoadPlayerData.
const RECENT_ENTRY_MS = 1000;

class WorldHandler {
    // userHandler: the link to the userserver (user/userhandler.js).
    constructor(userHandler, connection) {
        const self = this;

        this.userHandler = userHandler;
        this.connection = connection;

        this.playerSaveData = {};
        this.savesInProgress = new Set();

        // SECURITY: a connection that never logged in was kept for as long as
        // it liked, and there are only so many connection ids. A login key is
        // no good after this long anyway.
        this.loginTimer = setTimeout(() => {
            if (this.connection.isClosed) return;
            console.info('worldHandler: no login on connection ' + this.connection.id + ', closing it.');
            this.connection.disconnect();
        }, protocol.LIMITS.loginKeyTtlMs);
        this.loginTimer.unref();

        this.connection.listen(function (message) {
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
                    'WorldHandler: error handling action=' +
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
        this.connection.send(msg.serialize());
    }

    handleLoginPlayer(msg) {
        // (not the key: it lets whoever has it in)
        console.info('worldHandler, handleLoginPlayer: ' + msg[0]);
        const playerName = msg[0],
            playerHash = msg[1];

        // FIX: the client can be gone before its login packet is unpacked. Its
        // close handler has already run, so the player would have stayed in the
        // world, and the account 'already logged in', until a restart.
        if (this.connection.isClosed) return;

        let player = null;
        // SECURITY: never match an empty key (the userserver used to send ''
        // for "remember me" logins, so any client could claim those players),
        // and the key must belong to the player the client names.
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
        // Back in a world they never left (userhandler.js handlePlayerRejoin()).
        const rejoining = players.get(username) === player && player.packetHandler.isLost;
        if (players.has(username) && !rejoining) {
            console.info('player user is already logged in.');
            this.sendPlayerMessage(new Messages.Error('USER_ALREADY_LOGGEDIN'));
            this.connection.disconnect();
            return;
        }

        if (player.world && player.world.ban) {
            if (player.world.ban.isUserBanned(username)) {
                console.info('player user is banned from server.');
                this.sendPlayerMessage(new Messages.Error('USER_BANNED'));
                this.connection.disconnect();
                return;
            }
        } else {
            console.warn('handleLoginPlayer: world or world ban not set');
            this.sendPlayerMessage(new Messages.Error('CONNECT_ERROR'));
            this.connection.disconnect();
            return;
        }

        const world = player.world;
        if (world.closing) {
            console.info('handleLoginPlayer: shutting down, refusing ' + username);
            this.sendPlayerMessage(new Messages.Error('CONNECT_ERROR'));
            this.connection.disconnect();
            return;
        }
        // "nb_players_per_world" in config.json. Admins can always get in.
        if (!rejoining && world.maxPlayers > 0 && players.size >= world.maxPlayers && !player.isAdminAccount) {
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
        players.set(username, player);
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

    loadPlayerDataUserInfo(player, callback) {
        const user = player.user;
        const data = [
            user.name,
            user.hash,
            Number(user.gems),
            Utils.BinArrayToBase64(user.looks),
            // Account-level shared gold ("bank_gold" on userserver, see
            // redis.js's savePlayerInfo()/loadPlayerInfo()) -- already sent
            // separately below in loadPlayerDataInfo()'s
            // player.items.gold[1] (data[1][5] on the wire), so this is a
            // redundant second copy of the same value, not a new source of
            // truth. Added so userserver's DBH.savePlayerUserInfo() (which
            // now optionally writes "bank_gold" from its own 3rd data
            // element) has a value to
            // write on every save, the same as savePlayerInfo() already
            // does from loadPlayerDataInfo()'s copy.
            player.items.gold[1]
        ];

        if (callback) callback(user.name, data);
    }

    // The player record sent in WU_SAVE_PLAYER_DATA -- plain JSON with named
    // fields, stored by the userserver as it is (userserver
    // database/redis/storageformat.js describes every field).
    //
    // gold is this character's own gold (gold[0]). The account's shared gold
    // (gold[1], "bank_gold") goes in loadPlayerDataUserInfo() above instead,
    // since it's account-level.
    loadPlayerDataInfo(player, callback) {
        const num = (v) => Utils.NaN2Zero(Number(v));
        const exp = player.stats.exp;

        // the map's base index and the full-map position (map/mapgroup.js), so a save still names
        // the same spot after the map is split differently
        const pos = toSavedPosition(player.map, player.x, player.y);

        const data = {
            name: player.name,
            map: {
                mapIndex: num(pos[0]),
                x: num(pos[1]),
                y: num(pos[2]),
                orientation: num(player.orientation)
            },
            stats: {
                attack: num(player.stats.attack),
                defense: num(player.stats.defense),
                health: num(player.stats.health),
                energy: num(player.stats.energy),
                luck: num(player.stats.luck),
                free: num(player.stats.free)
            },
            exps: {
                base: num(exp.base),
                attack: num(exp.attack),
                defense: num(exp.defense),
                move: num(exp.move),
                sword: num(exp.sword),
                bow: num(exp.bow),
                hammer: num(exp.hammer),
                axe: num(exp.axe),
                logging: num(exp.logging),
                mining: num(exp.mining)
            },
            gold: player.items.gold[0],
            skills: player.skills.map((skill) => num(skill.skillXP)),
            pStats: {
                pvpKills: num(player.pStats[0]),
                pvpDeaths: num(player.pStats[1])
            },
            sprites: {
                armor: num(player.sprites[0]),
                weapon: num(player.sprites[1]),
                archerArmor: num(player.sprites[2]),
                archerWeapon: num(player.sprites[3])
            },
            colors: player.colors.slice(0, 2),
            shortcuts: player.shortcuts,
            completeQuests: player.quests.completeQuests,
            // Today's daily tasks and their progress (world/dailytasks.js).
            daily: player.daily.toSave()
        };

        if (callback) callback(player.name, data);
    }

    // The player's open quests, as objects:
    // { id, type, npcQuestId, count, status, data1, data2, object?, object2? }
    // (each quest object: { type, kind, count, chance, minLevel, maxLevel }).
    loadPlayerDataQuests(player, callback) {
        const questObject = (obj) => {
            const [type, kind, count, chance, minLevel, maxLevel] = obj.toArray(obj).map(
                (v) => Utils.NaN2Zero(parseInt(v, 10))
            );
            return { type, kind, count, chance, minLevel, maxLevel };
        };

        const quests = [];
        for (const quest of player.quests.quests) {
            if (
                !quest ||
                quest.status === Types.QuestStatus.COMPLETE ||
                Object.keys(quest).length === 0
            )
                continue;
            const [id, type, npcQuestId, count, status, data1, data2] = quest
                .toArray()
                .slice(0, 7)
                .map((v) => Utils.NaN2Zero(v));
            const rec = { id, type, npcQuestId, count, status, data1, data2 };
            if (quest.object) rec.object = questObject(quest.object);
            if (quest.object2) rec.object2 = questObject(quest.object2);
            quests.push(rec);
        }

        if (callback) callback(player.name, quests);
    }

    // [{ index, total, xpPaid }, ...] -- running totals and the XP given for
    // each (shared/js/achievementtotals.js).
    loadPlayerDataAchievements(player, callback) {
        const data = player.achievements.map((achievement) => {
            const [index, total, xpPaid] = achievement
                .toRedis(achievement)
                .map((v) => Utils.NaN2Zero(Number(v)));
            return { index, total, xpPaid };
        });

        if (callback) callback(player.name, data);
    }

    // [{ slot, kind, count, durability, durabilityMax, experience }, ...]
    loadPlayerDataItems(player, type, callback) {
        if (callback)
            callback(
                player.name,
                type,
                player.items.itemStore[type].toItemList()
            );
    }

    sendToUserServer(msg) {
        // Queued while the link is down, and sent if it comes back.
        this.userHandler.sendToUserServer(msg);
    }

    savePlayer(player, update) {
        console.info('worldHandler - savePlayer, name:' + player.name);
        const self = this;

        const playerName = player.name;

        if (self.savesInProgress.has(playerName)) {
            console.warn(
                'worldHandler - savePlayer, name:' +
                    playerName +
                    ' - a save is already in progress for this player; skipping overlapping call.'
            );
            return;
        }
        self.savesInProgress.add(playerName);

        const checkLoadDataFull = function (index, data) {
            const objData = self.playerSaveData[playerName];
            objData.count++;
            objData.data[index] = data;
            if (objData.count === 7) {
                const msg = new UserMessages.SavePlayerData(
                    playerName,
                    objData.data,
                    update
                );
                self.sendToUserServer(self._checkedSave(msg));
                delete self.playerSaveData[playerName];
                self.savesInProgress.delete(playerName);
            } else {
                self.playerSaveData[playerName] = objData;
            }
        };

        try {
            this._collectSaveData(player, checkLoadDataFull);
        } catch (err) {
            delete self.playerSaveData[playerName];
            self.savesInProgress.delete(playerName);
            console.error(
                'worldHandler - savePlayer failed for ' +
                    playerName +
                    ': ' +
                    ((err && err.stack) || err)
            );
        }
    }

    // The save as the userserver will read it, with anything it would refuse put
    // right first (protocol.repairPlayerSave): a refused save would leave the
    // player's data as it was at login.
    _checkedSave(msg) {
        const wire = JSON.parse(JSON.stringify(msg.serialize()));
        const res = protocol.check(wire);
        if (!res.ok) {
            console.error('savePlayer: ' + wire[1] + ' -- ' + res.reason + ' -- saving with that corrected.');
            protocol.repairPlayerSave(wire[2]);
        }
        return new UserMessages.SavePlayerData(wire[1], wire[2], wire[3] === 1);
    }

    _collectSaveData(player, checkLoadDataFull) {
        const self = this;
        const playerName = player.name;
        this.loadPlayerDataUserInfo(player, function (userName, data) {
            const objData = {};
            objData.data = new Array(7);
            objData.count = 0;

            self.playerSaveData[playerName] = objData;

            checkLoadDataFull(0, data);

            self.loadPlayerDataInfo(player, function (pn, data) {
                checkLoadDataFull(1, data);
            });

            self.loadPlayerDataQuests(player, function (pn, data) {
                checkLoadDataFull(2, data);
            });
            self.loadPlayerDataAchievements(player, function (pn, data) {
                checkLoadDataFull(3, data);
            });

            self.loadPlayerDataItems(player, 0, function (pn, type, data) {
                checkLoadDataFull(4, data);
            });
            self.loadPlayerDataItems(player, 1, function (pn, type, data) {
                checkLoadDataFull(5, data);
            });
            self.loadPlayerDataItems(player, 2, function (pn, type, data) {
                checkLoadDataFull(6, data);
            });
        });
    }
}

export default WorldHandler;
