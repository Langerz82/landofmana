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

import Messages from '../net/message.js';
import MobAI from '../entity/mob/mobai.js';
import Character from '../entity/character/character.js';
import Player from '../entity/player/player.js';
import Node from '../entity/node.js';
import { G_TILESIZE, G_SPATIAL_SIZE, G_DEBUG } from '../core/constants.js';
import SpatialIndex from './spatialindex.js';
import MapPathfindingService from './pathfindingservice.js';
import MapBroadcaster from './mapbroadcaster.js';
import TileClaims from './tileclaims.js';
import { mixin } from '../core/mixin.js';
import MapEntityFactory from './mapentityfactory.js';
import MapEntityQueries from './mapentityqueries.js';

// A map's entities: the registry (players, mobs, items, NPCs, ... by id),
// adding and removing them, and telling players what is around them
// (processWho). The rest is split out, all reached as map.entities.X(...):
//   mapentityfactory.js   creating entities (mixed in: same object)
//   mapentityqueries.js   proximity queries (mixed in: same object)
//   spatialindex.js       the spatial grid           (component)
//   pathfindingservice.js pathfinding                (component)
//   mapbroadcaster.js     per-player packet queues   (component)
//   tileclaims.js         tiles characters head to   (component)
class MapEntities {
    constructor(id, server, map) {
        this.id = id;
        this.map = map;
        this.server = server;
        this.world = server;

        this.entities = new Map();
        this.players = new Map();
        this.characters = new Map();
        this.npcplayers = new Map();
        this.mobs = new Map();
        this.items = new Map();
        this.npcs = new Map();
        this.blocks = new Map();

        this.tileClaims = new TileClaims((e) => this.entities.get(e.id) === e);

        this.broadcaster = new MapBroadcaster(this);
        this.pathfindingService = new MapPathfindingService(this);

        this.groups = {};

        this.pathfinder = null;
        this.pathingGrid = null;

        this.zoneGroupsReady = false;

        this.entityCount = 0;

        this.mobAI = null;

        this.cellsize = G_TILESIZE;

        this.harvest = {};

        this.initSpatialEntities(G_SPATIAL_SIZE);
    }

    initSpatialEntities(size) {
        this.spatialIndex = new SpatialIndex(this.map, size);
    }

    getSpatialEntities(arr) {
        return this.spatialIndex.getSpatialEntities(arr);
    }

    mapready() {
        this.initPathFinder();
        this.initPathingGrid();

        this.mobAI = new MobAI(this.server, this.map);
    }

    initPathFinder() {
        this.pathfindingService.initPathFinder();
    }

    initPathingGrid() {
        this.pathfindingService.initPathingGrid();
    }

    processWho(player, dist) {
        const width = player.config.screenWidth;
        const height = player.config.screenHeight;
        const self = this;
        const screens = [];

        const ids = player.knownIds;

        const pgx = ~~(player.x / G_TILESIZE);
        const pgy = ~~(player.y / G_TILESIZE);

        const arr = [pgx - width, pgy - height, pgx + width, pgy + height];
        const entities = this.getSpatialEntities(arr);

        for (const entity of entities) {
            if (entity && entity.isDead && !(entity instanceof Player)) continue;
            if (entity && !(entity === player) && self.isOffset(player, entity))
                screens.push(entity.id);
        }

        const knownSet = ids && ids.length > 0 ? new Set(ids) : null;
        const screenIds = knownSet
            ? screens.filter((id) => !knownSet.has(id))
            : screens;

        for (const id of screenIds) {
            const entity = self.getEntityById(id);
            if (entity && !(entity === player)) {
                player.knownIds.push(entity.id);
                self.sendToPlayer(player, entity.spawn());
                // Timed skill effects already on it (icons / tints / auras).
                if (
                    entity.activeEffects &&
                    entity.activeEffects.some((se) => se.duration > 0)
                )
                    self.sendToPlayer(player, new Messages.SkillEffects(entity));
                if (entity.path) {
                    const msg = new Messages.MovePath(entity, entity.path);
                    self.sendToPlayer(player, msg);
                }
            }
        }
    }

    processPackets() {
        this.broadcaster.processPackets();
    }

    sendToPlayer(player, message) {
        this.broadcaster.sendToPlayer(player, message);
    }

    sendBroadcast(message, ignoredPlayer) {
        this.broadcaster.sendBroadcast(message, ignoredPlayer);
    }

    sendNeighbours(entity, message, ignoredPlayer, areaLength) {
        this.broadcaster.sendNeighbours(
            entity,
            message,
            ignoredPlayer,
            areaLength
        );
    }

    addEntity(entity) {
        this.entities.set(entity.id, entity);
        if (entity instanceof Character) this.characters.set(entity.id, entity);
    }

    addPlayer(player) {
        console.info('addPlayer - player id: ' + player.id);
        this.addEntity(player);
        this.players.set(player.id, player);
        this.broadcaster.registerPlayer(player.id);
    }

    addItem(item) {
        this.addEntity(item);
        this.items.set(item.id, item);

        return item;
    }

    addSpatial(entity) {
        this.spatialIndex.add(entity);
    }

    removeSpatial(entity) {
        this.spatialIndex.remove(entity);
    }

    updateSpatial(entity) {
        this.spatialIndex.update(entity);
    }

    removeEntity(entity, destroy = true) {
        if (G_DEBUG) console.info('removeEntity: ' + entity.id);
        this.removeSpatial(entity);

        if (this.mobs.has(entity.id)) this.mobs.delete(entity.id);

        if (this.items.has(entity.id)) this.items.delete(entity.id);

        if (this.players.has(entity.id)) this.players.delete(entity.id);

        if (this.blocks.has(entity.id)) this.blocks.delete(entity.id);

        if (this.characters.has(entity.id)) this.characters.delete(entity.id);

        if (this.npcs.has(entity.id)) this.npcs.delete(entity.id);

        if (this.npcplayers.has(entity.id)) this.npcplayers.delete(entity.id);

        if (this.entities.has(entity.id)) this.entities.delete(entity.id);

        if (destroy) entity.destroy();
    }

    removePlayer(player, destroy = true) {
        console.info('removePlayer-called');
        const self = this;

        if (player instanceof Player) this.sendBroadcast(player.despawn());

        console.info('deleting player traces..');

        self.removeEntity(player, destroy);

        self.broadcaster.unregisterPlayer(player.id);
        //delete player;
        player = null;
    }

    removeNpcPlayer(player) {
        console.info('removePlayer-called');

        this.sendBroadcast(player.despawn(0));
        this.removeEntity(player);

        this.npcplayers.delete(player.id);
    }

    // Ids are numbers: entities get them from counters, and packet handlers
    // parseInt() any id they read from a message.
    getEntityById(id) {
        return this.entities.get(id);
    }

    getPlayerByName(name) {
        for (const p of this.players.values()) {
            if (p.name === name) return p;
        }
        return null;
    }

    setModifyGoldByName(name, mod) {
        const player = this.getPlayerByName(name);
        if (player) player.items.modifyGold(mod);
    }

    forEachEntity(callback) {
        for (const entity of this.entities.values()) {
            callback(entity);
        }
    }

    forEachPlayer(callback) {
        for (const entity of this.players.values()) {
            callback(entity);
        }
    }

    forEachMob(callback) {
        for (const entity of this.mobs.values()) {
            callback(entity);
        }
    }

    forEachCharacter(callback) {
        for (const entity of this.entities.values()) {
            if (entity instanceof Character) callback(entity);
        }
    }

    forEachNpcPlayer(callback) {
        for (const entity of this.npcplayers.values()) {
            if (entity instanceof Character) callback(entity);
        }
    }

    itemDespawn(item) {
        this.sendNeighbours(item, new Messages.Despawn(item));
        this.removeEntity(item);
    }

    // NOTE: chests are now just Node entities (Node.CHEST_KIND) spawned into
    // a regular EntityArea in mapmanager.js, so they respawn/despawn through
    // the same generic Node/EntityArea machinery as ore & tree nodes -- no
    // chest-specific bookkeeping is needed on this class anymore.

    findPath(character, x, y, ignoreList) {
        return this.pathfindingService.findPath(character, x, y, ignoreList);
    }

    // ---- Claimed tiles ----
    // A character that starts a path claims the tile it ends on, and releases it
    // when it stops (entitymovingpath.js). Spot pickers (getClosestSpot, mob
    // roaming, return to spawn) skip claimed tiles, so two characters don't pick
    // the same destination however far apart they start.
    claimTile(entity, x, y) {
        this.tileClaims.claim(entity, x, y);
    }

    releaseClaim(entity) {
        this.tileClaims.release(entity);
    }

    getTileClaim(x, y, except) {
        return this.tileClaims.get(x, y, except);
    }
}

// Spawning and proximity queries live in their own files (same object, same
// registries): mapentityfactory.js and mapentityqueries.js.
mixin(MapEntities, MapEntityFactory, MapEntityQueries);

export default MapEntities;
