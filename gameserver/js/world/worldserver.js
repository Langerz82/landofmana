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
import LeftPlayers from './leftplayers.js';
import Leaderboard from './leaderboard.js';
import KillCount from './killcount.js';

import TaskHandler from './taskhandler.js';
import BanManager from './banmanager.js';
import PartyManager from './partymanager.js';
import GuildManager from './guildmanager.js';

import LootManager from './lootmanager.js';

import Utils from '../../shared/server/serverutils.js';
import { MainConfig } from '../core/context.js';
import { G_UPDATE_INTERVAL, G_DEBUG, REGEN_MS } from '../core/constants.js';
import NotifyData from '../data/notificationdata.js';
import { STEP_MS } from '../core/gameloop.js';
import OnlinePlayers from './onlineplayers.js';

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

        self.players = new OnlinePlayers();
        self.left = new LeftPlayers();
        self.killCount = new KillCount();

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

        // Players to save: see saveTogether().
        self.exchanged = new Set();

        self.mapManager.onMapsReady(function () {
            console.info('ALL MAPS LOADED BITCHES!');
            self.maps = self.mapManager.maps;
            Utils.forEach(self.maps, function (map, k) {
                map.updater = new Updater(map);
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
            // Each notice is first due one interval after start-up.
            notify.lastTime = Date.now();
        });
    }

    // Reads the maps and fills them. Not done by the constructor, so that the tests can
    // have a world with maps of their own (test/helpers/gameworld.js).
    loadMaps() {
        this.mapManager.loadMaps();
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
        if (this.userServer.isConnected()) {
            this.userServer.sendPlayersList([...this.players].map((p) => p.name));
        } else {
            console.warn(
                'worldServer save: no user server connection aborting save.'
            );
            return false;
        }

        for (const p of this.players) p.save(update);
        return true;
    }

    // SECURITY: for players an item or gold has just passed between. If only one of them were
    // saved and the server then crashed, both would have it, or neither. They are saved
    // within a second, rather than each time, which dropping and picking up the same item
    // over and over would make a lot of work.
    saveTogether(...players) {
        for (const p of players) this.exchanged.add(p);
    }

    saveExchanges() {
        const players = [...this.exchanged];
        this.exchanged.clear();
        for (const p of players) {
            // One who has left was saved then, and may be back as someone newer.
            if (this.getPlayerByName(p.name) === p) p.save(true);
        }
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

        // Mobs react and attack at most this often (data/mobdata.js).
        loop.every(300, 'mob AI', function () {
            self.forEachMap(function (map) {
                if (map.entities.players.size > 0) {
                    map.entities.mobAI.update();
                }
            });
        });

        loop.every(1000, 'mob roaming', function () {
            self.forEachMap(function (map) {
                map.entities.mobAI.Roaming(map.entities.players.values());
            });
        });

        loop.every(REGEN_MS, 'regen', function () {
            self.regenTick();
        });

        // Idle timeout: disconnect players who haven't done anything
        // themselves for `idle_timeout_minutes` (config.json;
        // 0 or negative disables). Uses player.lastActivityTime, which
        // ignores the client's automatic background packets. Checked every
        // 30s, so a kick lands at most ~30s after the limit.
        const idleMinutes = MainConfig.idle_timeout_minutes;
        if (idleMinutes > 0) {
            const idleMs = idleMinutes * 60000;
            console.info('Idle timeout: ' + idleMinutes + ' minutes.');
            loop.every(30000, 'idle timeout', function () {
                const now = Date.now();
                // Copy: players leave self.players as their disconnects complete.
                for (const p of [...self.players]) {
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

        loop.every(1000, 'saving exchanges', function () {
            if (!self.closing) self.saveExchanges();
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

    // The online player of that name, or undefined.
    getPlayerByName(name) {
        return this.players.getByName(name);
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

        if (G_DEBUG) {
            console.info('effects: ' + JSON.stringify(effects));
            console.info('DAMAGE: ' + damage);
            console.info('CRIT: ' + crit);
        }

        // isAttack: a weapon / mob attack (not a DoT tick or trap), so
        // clients can draw it -- e.g. an arrow for a bow (Messages.Damage).
        entity.onDamage(attacker, hpMod, crit, effects, true);
    }

    // PlayerConnection: a player's login was accepted.
    addPlayer(player) {
        this.players.add(player);
        this.sendPlayerCount();
    }

    sendPlayerCount() {
        this.userServer.sendWorldPlayerCount(this.players.size, this.maxPlayers);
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
            player.id
        );
        player.packetHandler.inWorld = true;
    }

    // PacketHandler: an entered player's connection closed (after saving).
    handlePlayerExit(player) {
        console.debug('worldServer - handlePlayerExit.');
        this.party.removePlayer(player);
        this.guilds.onPlayerLogout(player);
        this.handlePlayerRemoved(player);
        player.map.entities.removePlayer(player);
    }

    handlePlayerRemoved(player) {
        console.debug('worldServer - handlePlayerRemoved.');
        this.players.remove(player);
        this.userServer.sendPlayerLogout(player);
        this.sendPlayerCount();
    }

    // Every 10s: players not in combat regain a sixth of their max HP.
    regenTick() {
        this.forEachMap(function (map) {
            map.entities.forEachPlayer(function (player) {
                if (
                    player instanceof Player &&
                    !player.isDead &&
                    !player.isLoadingMap() &&
                    !player.hasFullHealth() &&
                    !player.isInCombat()
                ) {
                    player.modHp(player.regenHp());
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
        const spec = MainConfig.start_map;
        let index = this.mapManager.resolveMapIndex(spec);
        if (index < 0 || !this.maps[index]) {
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
