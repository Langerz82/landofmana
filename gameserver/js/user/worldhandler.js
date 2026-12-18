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
import { toSavedPosition } from '../map/mapgroup.js';
import { check as formatCheck } from '../format.js';
import UserMessages from './usermessage.js';
import Messages from '../message.js';
import { Types } from '../common.js';
import Utils from '../utils.js';
import { hashes, players } from '../context.js';
import { G_DEBUG } from '../constants.js';
import { handleClientDataPacket } from '../clientdata.js';

class WorldHandler {
    constructor(main, connection) {
        const self = this;

        this.main = main;
        this.connection = connection;
        //this.userHandler = userHandler;

        this.playerSaveData = {};
        // FIX: savePlayer() below has no guard against two overlapping saves
        // for the same player (e.g. the periodic autosave landing back-to-
        // back with a disconnect-triggered save). It only works today
        // because every loadPlayerData*() helper invokes its callback
        // synchronously, so playerSaveData[playerName] is fully built and
        // flushed within one savePlayer() call before a second one could
        // ever interleave. A future change that makes any of those loaders
        // genuinely async (e.g. a real DB round-trip) would let a second
        // call's objData silently stomp the first's mid-flight, corrupting
        // or dropping a save. Tracked here so savePlayer() can refuse to
        // start a second save for a player that already has one in flight.
        this.savesInProgress = new Set();

        this.connection.listen(function (message) {
            // PERF: unconditional JSON.stringify + log on every message on
            // this connection -- gated behind G_DEBUG like the equivalent
            // logging on the client-facing channel (packets/packethandler.js).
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

            // FIX: this listener runs directly on socket.io's event emitter
            // (no catch of its own around listener callbacks) and, unlike
            // packets/packethandler.js's identical pattern (which has a
            // documented FIX for exactly this), had no try/catch -- any
            // exception thrown inside handleLoginPlayer() (a malformed
            // login payload hitting an edge case, a downstream failure,
            // etc.) would propagate out uncaught. This listener is reachable
            // by a client that hasn't even logged in yet, so a crafted
            // CW_LOGIN_PLAYER payload could crash the whole gameserver
            // process -- and every other connected player's session with
            // it -- before authentication has even happened. Wrapping
            // mirrors packethandler.js's containment: at worst, one bad
            // login attempt breaks its own connection.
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
        console.info('worldHandler, handleLoginPlayer: ' + JSON.stringify(msg));
        const playerName = msg[0],
            playerHash = msg[1];

        let player = null;
        // FIX: was `hashes.hasOwnProperty(playerHash)` / `hashes[playerHash]`
        // -- treating the `hashes` Map as a plain object -- paired with
        // userhandler.js writing into it the same way (see the matching fix
        // there). Neither side ever called hashes.delete(), so a login hash
        // was never invalidated after being used: the same one-time token
        // could be replayed later to fetch the same `player` object again,
        // and every login permanently leaked one entry for the life of the
        // process. Using the real Map API and deleting the entry the moment
        // it's consumed here (whether or not the login ultimately succeeds
        // past the checks below) closes both the leak and the replay.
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
        if (players.has(username)) {
            console.info('player user is already logged in.');
            // FIX: was the raw English sentence 'user already logged in.',
            // sent straight to the client and displayed verbatim. Send the
            // shared/data/lang.json key instead (gameclient.js's
            // onServerError does `lang.data[data[0]]`), so the message stays
            // in one place if it's ever reworded/translated instead of
            // having a second, hardcoded copy living on this server.
            this.sendPlayerMessage(new Messages.Error('USER_ALREADY_LOGGEDIN'));
            this.connection.disconnect();
            return;
        }

        // FIX: `players.set(username, player)` used to run here, before the
        // ban/world checks below. Both of those checks' early-return
        // branches (banned user, or world/world.ban not set) call
        // this.connection.disconnect() -- which only closes the socket
        // (ws.js), it does NOT remove the entry from `players` -- that only
        // happens via the packetHandler.onExit cleanup wired up inside
        // player.start(), which those branches return before reaching. So a
        // banned (or misconfigured-world) login attempt left a permanent
        // entry in `players`, and the `players.has(username)` check above
        // would then reject every future login attempt for that username,
        // forever, even after an unban -- until the process restarted.
        // Moving the `players.set()` to after both checks means it only
        // happens once we're actually committed to letting the player in.
        if (player.world && player.world.ban) {
            if (player.world.ban.isUserBanned(username)) {
                console.info('player user is banned from server.');
                // FIX: same as the USER_ALREADY_LOGGEDIN case above -- send
                // the lang.json key directly instead of a hardcoded
                // 'user is banned.' string.
                this.sendPlayerMessage(new Messages.Error('USER_BANNED'));
                this.connection.disconnect();
                return;
            }
        } else {
            // FIX: this branch only logged a warning and returned -- unlike
            // every other early-return above (banned user; already-logged-in
            // user), it never disconnected the socket or told the client
            // anything went wrong. If `world`/`world.ban` is ever unset
            // (misconfigured world init, or a future refactor/race where
            // this handler processes a login before `world.ban` is
            // assigned), the connecting client's CW_LOGIN_PLAYER request was
            // silently dropped: no WU_PLAYER_LOGGED_IN reply, no error
            // message, and the socket left open indefinitely with the
            // client stuck on the login screen -- and since the one-time
            // login hash was already consumed (hashes.delete() above), not
            // even a client retry on that same connection could ever
            // complete login. Send an error and close the connection, same
            // as the sibling checks above, instead of leaving the client
            // hanging. Reusing 'CONNECT_ERROR' (shared/data/lang.json)
            // rather than inventing a new, untranslated key -- its existing
            // "error connecting to the ... server, try again soon" wording
            // fits this internal-misconfiguration case well enough, and
            // every other Messages.Error(...) call in this file already
            // sends an existing lang.json key rather than a raw string (see
            // the FIX comments on the sibling branches above).
            console.warn('handleLoginPlayer: world or world ban not set');
            this.sendPlayerMessage(new Messages.Error('CONNECT_ERROR'));
            this.connection.disconnect();
            return;
        }

        players.set(username, player);

        // Read before start(): guildmanager clears the flag.
        const isNewCharacter = !!player.isNewCharacter;

        player.start(this.connection);

        this.sendToUserServer(
            new UserMessages.playerLoggedIn(1, player.user.name, playerName)
        );

        // FIX: a new character is only added to its account (and its record
        // written) by a save, and the first save used to be at logout -- if
        // this gameserver crashed or was killed before then, the character
        // was lost (and its name stayed reserved). Save it once now, as an
        // update save (the player stays logged in).
        if (isNewCharacter) player.save(true);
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
            // element -- see that method's FIX comment) has a value to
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
                _.isEmpty(quest)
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
        // FIX: `this.userConnection` used to be a snapshot taken once, in
        // main.js's server.onConnect handler, at the moment the player's
        // socket connected (`wh.userConnection = server.userHandler ? ... :
        // null`). `server.userHandler` is only populated asynchronously once
        // this gameserver's own outbound connection to the userserver
        // finishes -- so any player who connected before that completed (a
        // gameserver restart racing reconnecting clients, or a slow/flaky
        // userserver link) got `userConnection` permanently stuck at `null`
        // for the rest of that session, with no re-assignment ever
        // happening afterward. Since disconnect-triggered `savePlayer()` is
        // typically the only save a session gets (no periodic autosave
        // exists), every send silently no-op'd here and the whole session's
        // state -- equipped items, inventory, stats, everything -- was lost
        // with only an easily-missed `console.info` log.
        // Reading `this.main.userHandler` (the live `server` object, see the
        // `new WorldHandler(server, conn)` call site) at send-time instead
        // of caching a stale snapshot means every send always uses whatever
        // userserver connection is current -- including after the initial
        // connect finishes, and after any later reconnect.
        const userHandler = this.main && this.main.userHandler;
        const userConnection =
            this.userConnection || (userHandler && userHandler.connection);
        if (userConnection) userConnection.send(msg.serialize());
        else
            console.error(
                'worldHandler: sendToUserServer called without userConnection being set (player save/message lost): ' +
                    JSON.stringify(msg.serialize())
            );
    }

    savePlayer(player, update) {
        console.info('worldHandler - savePlayer, name:' + player.name);
        const self = this;

        //console.info("SAVING PLAYER: "+player.name);
        //try { throw new Error(); } catch(err) { console.info(err.stack); }
        const username = player.user.name;
        const playerName = player.name;

        // FIX: guard against a second savePlayer() call for the same player
        // starting while one is already in flight -- see the
        // this.savesInProgress NOTE in the constructor above. Skipping (and
        // logging) a re-entrant call is safer than letting it silently
        // reset/stomp self.playerSaveData[playerName] mid-build.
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
                self.sendToUserServer(msg);
                delete self.playerSaveData[playerName];
                self.savesInProgress.delete(playerName);
            } else {
                self.playerSaveData[playerName] = objData;
            }
        };

        // FIX: savesInProgress was only cleared once all 7 parts arrived, so
        // any exception while collecting them left this player marked "save
        // in progress" for the rest of the session and every later save was
        // silently skipped. Collection is synchronous, so a try/catch here
        // is enough to clear the flag on failure.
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
