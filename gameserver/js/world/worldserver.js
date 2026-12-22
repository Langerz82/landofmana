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

import Player from '../entity/player/player.js';
import MapManager from '../map/mapmanager.js';

import Messages from '../net/message.js';


import Updater from '../map/updater.js';

import MobCallback from '../callbacks/mobcallback.js';
import NpcMoveCallback from '../callbacks/npcmovecallback.js';
import PlayerCallback from '../callbacks/playercallback.js';

import Auction from './auction.js';
import Looks from './looks.js';
import Leaderboard from './leaderboard.js';

import TaskHandler from './taskhandler.js';
import BanManager from './banmanager.js';
import PartyManager from './partymanager.js';
import GuildManager from './guildmanager.js';

import LootManager from './lootmanager.js';

import Utils from '../core/utils.js';
// `players` is live server state owned by main.js; G_UPDATE_INTERVAL/G_DEBUG
// are static constants that moved to constants.js (see that file's header).
import { players, MainConfig } from '../core/context.js';
import { G_UPDATE_INTERVAL, G_DEBUG } from '../core/constants.js';
import NotifyData from '../data/notificationdata.js';
import { STEP_MS } from '../core/gameloop.js';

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

        // Set by app/lifecycle.js: a shutdown has started, so play has stopped;
        // and its last save has been sent.
        self.closing = false;
        self.closingSaved = false;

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

        // Notifications.
        self.notify = NotifyData.Notifications;
        Utils.forEach(self.notify, function (notify) {
            // FIX: every notice went out a minute after start-up, whatever its interval.
            notify.lastTime = Date.now();
        });

    }

    // Every minute: the periodic world notices (data/notifications.json) that
    // are due.
    sendNotifications() {
        const self = this;
        Utils.forEach(self.notify, function (notify) {
            if (Date.now() - notify.lastTime >= notify.interval * 60000) {
                self.sendWorld(new Messages.Notify('NOTICE', notify.textid));
                notify.lastTime = Date.now();
            }
        });
    }

    notifyWorld(msg) {
        this.sendWorld(new Messages.Notify('GLOBAL', msg));
    }

    stop() {
        this.save();
    }

    savePlayers(update) {
        if (this.userHandler.isConnected()) {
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

    // Sends everything to the userserver. This only starts the save: whether
    // it reached the database is confirmed by the userserver (UW_WORLD_SAVED,
    // see Lifecycle.closeServer).
    save(update) {
        this.savePlayers(update);
        this.auction.save(this);
        this.looks.save(this);
        this.guilds.save();
        this.ban.save();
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

    // Adds the world's recurring work to the game loop (core/gameloop.js),
    // in the order it runs within a step. Movement comes first and the packet
    // flush last, so anything a step produces reaches the clients that step.
    run(loop) {
        const self = this;

        loop.every(G_UPDATE_INTERVAL, 'movement', function () {
            self.update();
        });

        // 300ms: what mob AI has always actually run at (it asked for 256ms,
        // but the old 50ms timer tick only fired it every 300ms).
        loop.every(300, 'mob AI', function () {
            self.forEachMap(function (map) {
                if (map.entities.players.size > 0) {
                    map.entities.mobAI.update();
                }
            });
        });

        loop.every(1000, 'mob roaming', function () {
            self.forEachMap(function (map) {
                for (const p of map.entities.players.values()) {
                    map.entities.mobAI.Roaming(p);
                }
            });
        });

        loop.every(10000, 'regen', function () {
            self.regenTick();
        });

        // Idle timeout: disconnect players who haven't done anything
        // themselves for `idle_timeout_minutes` (config.json; default 30,
        // 0 or negative disables). Uses player.lastActivityTime, which
        // ignores the client's automatic background packets. Checked every
        // 30s, so a kick lands at most ~30s after the limit.
        const idleMinutes =
            MainConfig && MainConfig.idle_timeout_minutes !== undefined
                ? Number(MainConfig.idle_timeout_minutes)
                : 30;
        if (idleMinutes > 0) {
            const idleMs = idleMinutes * 60000;
            console.info('Idle timeout: ' + idleMinutes + ' minutes.');
            loop.every(30000, 'idle timeout', function () {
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
            });
        } else {
            console.info('Idle timeout: disabled.');
        }

        loop.every(60000, 'notifications', function () {
            self.sendNotifications();
        });

        loop.every(600000, 'autosave', function () {
            if (!self.closing) self.save(true);
        });

        loop.every(STEP_MS, 'packet flush', function () {
            self.forEachMap(function (map) {
                if (map.updater && map.entities.players.size > 0) {
                    map.entities.processPackets();
                }
            });
        });
    }

    loggedInPlayer(name) {
        return typeof this.getPlayerByName(name) === 'object';
    }

    getPlayerByName(name) {
        // SECURITY: `name` is whatever a client typed. "__proto__" used to find
        // Object.prototype here, and a guild invite to that "player" then
        // changed every object in the server.
        const key = String(name).toLowerCase();
        return Object.hasOwn(this.objPlayers, key) ? this.objPlayers[key] : undefined;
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

    // Player.start(): the player's connection is set up.
    handlePlayerConnect(player) {
        console.info('worldServer - handlePlayerConnect.');
        if (this.players.indexOf(player) < 0) {
            this.players.push(player);
            this.userHandler.sendWorldPlayerCount(this.players.length, this.maxPlayers);
        }
        this.objPlayers[player.name.toLowerCase()] = player;
    }

    // Player.sendPlayerToClient(): the player's data is loaded; place them
    // where they left the world, or at the start.
    handlePlayerEnter(player) {
        player.map = player.returnTo ? player.returnTo.map : this.getStartMap();
        player.mapIndex = player.map.index;
        player.map.entities.addPlayer(player);
        // (the client's entry sets it again, but they may be gone before that)
        const at = player.returnTo || player.map.getRandomStartingPosition();
        if (at) player.setPosition(at.x, at.y);
        console.info('Player: ' + player.name + ' has entered the ' + player.map.name + ' map.');
        player.map.entities.sendBroadcast(
            new Messages.Notify('MAP', 'MAP_ENTERED', [player.name, player.map.name]),
            true
        );
        player.packetHandler.inWorld = true;
    }

    // PacketHandler: an entered player's connection closed (after saving).
    handlePlayerExit(player) {
        console.info('worldServer - handlePlayerExit.');
        this.party.removePlayer(player);
        this.guilds.onPlayerLogout(player);
        this.handlePlayerRemoved(player);
        console.info('delete user: ' + player.user.name);
        players.delete(player.user.name);
        player.map.entities.removePlayer(player);
    }

    handlePlayerRemoved(player) {
        console.info('worldServer - handlePlayerRemoved.');
        delete this.objPlayers[player.name.toLowerCase()];
        Utils.removeFromArray(this.players, player);
        this.userHandler.sendPlayerLogout(player);
        this.userHandler.sendWorldPlayerCount(this.players.length, this.maxPlayers);
    }

    // Every 10s: players not in combat regain a sixth of their max HP.
    regenTick() {
        this.forEachMap(function (map) {
            map.entities.forEachPlayer(function (player) {
                if (
                    player instanceof Player &&
                    !player.isDead &&
                    !player.hasFullHealth() &&
                    !player.isInCombat()
                ) {
                    player.modHp(Math.floor(player.stats.hpMax / 6));
                }
            });
        });
    }

    // The map players without a (usable) saved position enter the world on: config.json's "start_map" (a map index, a map name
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

    sendWorld(message) {
        const self = this;
        self.forEachMap(function (map) {
            map.entities.sendBroadcast(message);
        });
    }

}

export default World;
