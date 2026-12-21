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

/**
 * @type GameWorld Handler
 */
import Entity from './entity/entity.js';

import Character from './entity/character/character.js';
import NpcStatic from './entity/npcstatic.js';
import NpcMove from './entity/npcmove.js';
import Player from './entity/player/player.js';
import Mob from './entity/mob/mob.js';
import Node from './entity/node.js';
//import Main from './main.js';
import MapManager from './map/mapmanager.js';
//import MapEntities from './mapentities.js';

import Messages from './message.js';

import Pathfinder from './pathfinder.js';

import Updater from './updater.js';

import MobCallback from './callbacks/mobcallback.js';
import NpcMoveCallback from './callbacks/npcmovecallback.js';
import PlayerCallback from './callbacks/playercallback.js';

import Auction from './world/auction.js';
import Looks from './world/looks.js';
import Leaderboard from './world/leaderboard.js';

import TaskHandler from './world/taskhandler.js';
import BanManager from './world/banmanager.js';
import PartyManager from './world/partymanager.js';
import GuildManager from './world/guildmanager.js';

import LootManager from './world/lootmanager.js';

import Utils from './utils.js';
// `players` is live server state owned by main.js; G_UPDATE_INTERVAL/G_DEBUG
// are static constants that moved to constants.js (see that file's header).
import { players, MainConfig } from './context.js';
import { G_UPDATE_INTERVAL, G_DEBUG } from './constants.js';
import NotifyData from './data/notificationdata.js';
import Scheduler from './scheduler.js';

class World {
    constructor(id, maxPlayers, socket) {
        const self = this;

        self.id = id;
        self.maxPlayers = maxPlayers;
        self.socket = socket;

        // New Several Maps per World Server.
        self.mapManager = new MapManager(self);
        self.taskHandler = new TaskHandler();

        self.maps = self.mapManager.maps;

        self.players = [];
        self.objPlayers = {};

        self.ban = new BanManager(self);
        self.party = new PartyManager(self);
        self.guilds = new GuildManager(self);
        self.loot = new LootManager(self);

        self.mobCallback = new MobCallback();
        self.playerCallback = new PlayerCallback();
        self.npcMoveCallback = new NpcMoveCallback();

        self.itemCount = 0;

        self.mapManager.onMapsReady(function () {
            console.info('ALL MAPS LOADED BITCHES!');
            self.maps = self.mapManager.maps;
            Utils.forEach(self.maps, function (map, k) {
                map.updater = new Updater(self, map);
            });
            self.initStartMap();
        });

        self.auction = new Auction(self);
        self.looks = new Looks();
        self.leaderboard = new Leaderboard();

        self.lastUpdateTime = Date.now();

        self._idleStart = Date.now();

        self.PLAYERS_SAVED = false;
        self.AUCTIONS_SAVED = false;
        self.LOOKS_SAVED = false;
        self.BANS_SAVED = false;
        /**
         * Handlers
         */
        self.onPlayerConnect(function (player) {
            console.info('worldServer - onPlayerConnect.');
            if (self.players.indexOf(player) < 0) {
                self.players.push(player);
                self.userHandler.sendWorldPlayerCount(
                    self.players.length,
                    self.maxPlayers
                );
            }
            self.objPlayers[player.name.toLowerCase()] = player;
        });

        self.onPlayerRemoved(function (player) {
            console.info('worldServer - onPlayerRemoved.');
            delete self.objPlayers[player.name.toLowerCase()];
            Utils.removeFromArray(self.players, player);
            self.userHandler.sendPlayerLogout(player);
            self.userHandler.sendWorldPlayerCount(
                self.players.length,
                self.maxPlayers
            );
        });

        self.onPlayerEnter(function (player) {
            player.map = self.getStartMap();
            player.mapIndex = player.map.index;
            player.map.entities.addPlayer(player);

            console.info(
                'Player: ' +
                    player.name +
                    ' has entered the ' +
                    player.map.name +
                    ' map.'
            );

            player.map.entities.sendBroadcast(
                new Messages.Notify('MAP', 'MAP_ENTERED', [
                    player.name,
                    player.map.name
                ]),
                true
            );

            player.packetHandler.onBroadcast(function (message, ignoreSelf) {
                player.map.entities.sendBroadcast(
                    message,
                    ignoreSelf ? player.id : null
                );
            });

            player.packetHandler.onExit(function (player) {
                console.info('worldServer, packetHandler.onExit.');

                self.party.removePlayer(player);
                self.guilds.onPlayerLogout(player);

                if (self.removed_callback) self.removed_callback(player);

                console.info('delete user: ' + player.user.name);
                players.delete(player.user.name);
                player.map.entities.removePlayer(player);
                //delete player;
                player = null;
            });

            if (self.added_callback) self.added_callback();
        });

        self.onRegenTick(function () {
            const fnPlayer = function (player) {
                if (player instanceof Player) {
                    if (
                        !player.isDead &&
                        !player.hasFullHealth() &&
                        !player.isAttacked()
                    ) {
                        player.modHp(Math.floor(player.stats.hpMax / 6));
                    }
                }
            };

            self.forEachMap(function (map) {
                map.entities.forEachPlayer(fnPlayer);
            });
        });

        // Notifications.
        self.notify = NotifyData.Notifications;
        Utils.forEach(self.notify, function (notify) {
            notify.lastTime = Date.now() - self._idleStart;
        });

        Scheduler.every(function () {
            Utils.forEach(self.notify, function (notify) {
                if (Date.now() - notify.lastTime >= notify.interval * 60000) {
                    self.sendWorld(
                        new Messages.Notify('NOTICE', notify.textid)
                    );
                    notify.lastTime = Date.now();
                }
            });
        }, 60000);
    }

    notifyWorld(msg) {
        this.sendWorld(new Messages.Notify('GLOBAL', msg));
    }

    stop() {
        this.save();
    }

    isSaved() {
        return (
            this.PLAYERS_SAVED &&
            this.AUCTIONS_SAVED &&
            this.LOOKS_SAVED &&
            this.BANS_SAVED
        );
    }

    savePlayers(update) {
        if (this.userHandler) {
            const playerNameList = [];
            Utils.forEach(this.players, function (p) {
                playerNameList.push(p.name);
            });
            this.userHandler.sendPlayersList(playerNameList);
        } else {
            console.warn(
                'worldServer save: no user server connection aborting save.'
            );
            return false;
        }

        Utils.forEach(this.players, function (p) {
            p.save(update);
        });
        return true;
    }

    setSaves(setSave) {
        this.PLAYERS_SAVED = setSave;
        this.AUCTIONS_SAVED = setSave;
        this.LOOKS_SAVED = setSave;
        this.BANS_SAVED = setSave;
    }

    save(update) {
        if (this.savePlayers(update)) this.PLAYERS_SAVED = true;

        if (this.auction.save(this)) this.AUCTIONS_SAVED = true;

        if (this.looks.save(this)) this.LOOKS_SAVED = true;

        this.guilds.save();

        if (this.ban.save()) {
            this.BANS_SAVED = true;
        }

        if (update) {
            this.setSaves(false);
        }
    }

    update() {
        const self = this;

        this.lastUpdateTime = Date.now();

        self.forEachMap(function (map) {
            if (map.updater && map.entities.players.size > 0) {
                map.updater.update();
            }
        });
    }

    forEachMap(callback) {
        Utils.forEach(this.maps, function (map) {
            if (map && map.isReady && map.isLoaded && map.entities && callback)
                callback(map);
        });
    }

    run() {
        const self = this;

        // NOTE: these two stay on plain setInterval() rather than the
        // shared Scheduler (gameserver/js/scheduler.js) -- Scheduler's tick
        // resolution is 50ms, which is coarser than both of these periods
        // (G_UPDATE_INTERVAL is ~32ms, this one is 16ms). Routing them
        // through it would silently cap movement smoothness and packet-flush
        // responsiveness to Scheduler's own tick rate instead of their
        // actual configured rate -- a real, player-visible latency
        // regression for zero benefit (neither of these scales with entity
        // count the way the per-entity timers Scheduler targets did; there
        // is and only ever will be exactly one of each).
        setInterval(function () {
            self.update();
        }, G_UPDATE_INTERVAL);

        const processPackets = function () {
            self.forEachMap(function (map) {
                if (map.updater && map.entities.players.size > 0) {
                    map.entities.processPackets();
                }
            });
        };
        setInterval(processPackets, 16);

        Scheduler.every(function () {
            self.forEachMap(function (map) {
                if (map.entities.players.size > 0) {
                    map.entities.mobAI.update();
                }
            });
        }, 256);

        // Idle timeout: disconnect players who haven't done anything
        // themselves for `idle_timeout_minutes` (config.json; default 30,
        // 0 or negative disables). Uses player.lastActivityTime, which
        // ignores the client's automatic background packets -- the old
        // check here used user.lastPacketTime, which those packets refresh
        // every few seconds, so it never fired. Checked every 30s, so a
        // kick lands at most ~30s after the limit.
        const idleMinutes =
            MainConfig && MainConfig.idle_timeout_minutes !== undefined
                ? Number(MainConfig.idle_timeout_minutes)
                : 30;
        if (idleMinutes > 0) {
            const idleMs = idleMinutes * 60000;
            console.info('Idle timeout: ' + idleMinutes + ' minutes.');
            Scheduler.every(function () {
                const now = Date.now();
                // Copy: players leave self.players as their disconnects complete.
                for (const p of self.players.slice()) {
                    if (!p.packetHandler || p.idleKicked) continue;
                    if (now - p.lastActivityTime < idleMs) continue;
                    console.info(
                        'Idle timeout: disconnecting player ' +
                            p.name +
                            ' after ' +
                            idleMinutes +
                            ' minutes of inactivity.'
                    );
                    p.packetHandler.timeout();
                }
            }, 30000);
        } else {
            console.info('Idle timeout: disabled.');
        }

        Scheduler.every(function () {
            if (self.regen_callback) {
                self.regen_callback();
            }
        }, 10000);

        Scheduler.every(function () {
            self.forEachMap(function (map) {
                for (const p of map.entities.players.values()) {
                    map.entities.mobAI.Roaming(p);
                }
            });
        }, 1000);

        Scheduler.every(function () {
            self.save(true);
        }, 600000);
    }

    loggedInPlayer(name) {
        return typeof this.getPlayerByName(name) === 'object';
    }

    getPlayerByName(name) {
        return this.objPlayers[name.toLowerCase()];
    }

    handleDamage(entity, attacker, damage, crit) {
        const effects = [];
        if (entity.effects) {
            if (G_DEBUG)
                console.info(
                    'entity.effects: ' + JSON.stringify(entity.effects)
                );

            Utils.forEach(entity.effects, function (v, k) {
                if (v === 1) effects.push(parseInt(k));
            });
        }

        const hpMod = -damage;
        const epMod = 0;

        if (G_DEBUG) {
            console.info('effects: ' + JSON.stringify(effects));
            console.info('DAMAGE: ' + damage);
            console.info('CRIT: ' + crit);
        }

        //attacker, hpMod, epMod, crit, effects
        // isAttack: a weapon / mob attack (not a DoT tick or trap), so
        // clients can draw it -- e.g. an arrow for a bow (Messages.Damage).
        entity.onDamage(attacker, hpMod, epMod, crit, effects, true);
    }

    onPlayerConnect(callback) {
        this.connect_callback = callback;
    }

    // The map every player enters the world on: config.json's "start_map" (a map index, a map name
    // from maps/maplist.json, or a split map such as "map1" for its start town -- see
    // MapManager.resolveMapIndex()). Players land on its starting checkpoint. Falls back to map0 (index 0)
    // if the setting is missing or names no map that can be landed on.
    initStartMap() {
        const DEFAULT_START_MAP = 0;
        const spec = MainConfig ? MainConfig.start_map : undefined;
        let index = this.mapManager.resolveMapIndex(spec);
        if (index < 0 || !this.maps[index]) {
            if (spec !== undefined)
                console.error('start_map "' + spec + '" is not a map in maps/maplist.json; using map ' + DEFAULT_START_MAP + '.');
            index = DEFAULT_START_MAP;
        } else if (!this.maps[index].hasStartingPosition()) {
            console.error('start_map "' + spec + '" (' + this.maps[index].name + ') has no checkpoints to start on; using map ' + DEFAULT_START_MAP + '.');
            index = DEFAULT_START_MAP;
        }
        this.startMapIndex = index;
        console.info('Start map: ' + index + ' (' + this.maps[index].name + ')');
    }

    getStartMap() {
        const index = this.startMapIndex !== undefined ? this.startMapIndex : 0;
        return this.maps[index];
    }

    onPlayerEnter(callback) {
        this.enter_callback = callback;
    }

    onPlayerRemoved(callback) {
        this.removed_callback = callback;
    }

    onRegenTick(callback) {
        this.regen_callback = callback;
    }

    sendWorld(message) {
        const self = this;
        self.forEachMap(function (map) {
            map.entities.sendBroadcast(message);
        });
    }

}

export default World;
