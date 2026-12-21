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

import NpcStatic from '../entity/npcstatic.js';
import NpcMove from '../entity/npcmove.js';
import Messages from '../net/message.js';
import MobAI from '../entity/mob/mobai.js';
import Utils from '../core/utils.js';
import { ItemTypes } from '../core/common.js';
import Character from '../entity/character/character.js';
import Block from '../entity/block.js';
import Mob from '../entity/mob/mob.js';
import Item from '../entity/item.js';
import Player from '../entity/player/player.js';
import Node from '../entity/node.js';
import ItemRoom from '../items/itemroom.js';
import { Types } from '../core/common.js';
import NpcData from '../data/npcdata.js';
import { G_TILESIZE, G_SPATIAL_SIZE, G_DEBUG } from '../core/constants.js';
import SpatialIndex from './spatialindex.js';
import MapPathfindingService from './pathfindingservice.js';
import MapBroadcaster from './mapbroadcaster.js';

// This file used to hold the spatial-grid mechanics, the pathfinding
// orchestration, and the per-player packet queue directly, alongside the
// entity registry (the players/mobs/items/... Maps) and the proximity-query
// helpers built on top of them. The first three were self-contained enough
// to move out into spatialindex.js/pathfindingservice.js/mapbroadcaster.js;
// the registry and query methods stayed here because they call into each
// other and into the spatial index constantly (e.g. removeEntity() touches
// six different Maps and calls removeSpatial(); processWho() chains
// getSpatialEntities() -> isOffset() -> getEntityById() -> sendToPlayer()),
// so splitting those further would trade a flat, readable file for a maze
// of cross-object back-references. Every method this class used to
// implement directly for the extracted concerns (getSpatialEntities/
// addSpatial/removeSpatial/updateSpatial, initPathFinder/initPathingGrid/
// findPath, processPackets/sendToPlayer/sendBroadcast/sendNeighbours) is
// still callable exactly the same way -- `map.entities.X(...)` -- as a
// one-line delegate to the relevant helper, so nothing outside this file
// needed to change.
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

        // Tiles that moving characters are heading to: tile key -> Set of
        // entities. See claimTile()/getTileClaim().
        this.tileClaims = new Map();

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

    spawnNpcs(count) {
        let npc;
        for (let i = 0; i < count; ++i) {
            npc = this._createNpc('Npc' + i);
        }
    }

    _createNpc(name) {
        const self = this;

        const pos = this.spaceEntityRandomApart(2, function () {
            return self.map.getRandomPosition();
        });

        return self.addNpcMove(0, pos.x, pos.y);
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

    isOffset(entity, entity2, extra, cameraHalfX, cameraHalfY) {
        extra = (extra || 0) * G_TILESIZE;
        cameraHalfX = (cameraHalfX || 32) * G_TILESIZE;
        cameraHalfY = (cameraHalfY || 32) * G_TILESIZE;

        const minX = Math.max(0, entity.x - cameraHalfX - extra);
        const minY = Math.max(0, entity.y - cameraHalfY - extra);
        const maxX = Math.min(
            this.map.width * G_TILESIZE,
            entity.x + cameraHalfX + extra
        );
        const maxY = Math.min(
            this.map.height * G_TILESIZE,
            entity.y + cameraHalfY + extra
        );

        return (
            entity2.y >= minY &&
            entity2.y <= maxY &&
            entity2.x >= minX &&
            entity2.x <= maxX
        );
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

    createEntity(data) {
        let entity = null;
        if (data.type === Types.EntityTypes.MOB) {
            entity = this.addMob(data.kind, data.x, data.y, null);
            if (data.level)
                entity.level = data.level;
            if (data.spriteName) entity.spriteOverride = data.spriteName;
        }
        else if (data.type === Types.EntityTypes.ITEM ||
            data.type === Types.EntityTypes.ITEMLOOT)
        {
            let itemRoom = new ItemRoom([data.kind, 1, null, null, 0]);
            if (data.durability)
                itemRoom.itemDurability = data.durability;
            if (data.durabilityMax)
                itemRoom.itemDurabilityMax = data.durabilityMax;
            if (data.count)
                itemRoom.itemNumber = data.count;

            entity = this.createItem(
                itemRoom,
                data.x,
                data.y
            );
            this.addItem(entity);
        }
        else if (data.type === Types.EntityTypes.NPCMOVE ||
            data.type === Types.EntityTypes.NPCSTATIC)
        {
            if (data.type === Types.EntityTypes.NPCMOVE) {
                entity = this.addNpcMove(data.kind, data.x, data.y);
            }
            if (data.type === Types.EntityTypes.NPCSTATIC) {
                entity = this.addNpcStatic(data.kind, data.x, data.y);
            }
            if (entity) {
                if (data.name) entity.name = data.name;
                if (data.spriteName) entity.spriteOverride = data.spriteName;
                // An NPC's quests come from their ids (map index + entity
                // id, questid.js), set when it's created -- not from a
                // "quests" list here.
            }
        }
        else if (data.type === Types.EntityTypes.BLOCK) {
            entity = this.addBlock(data.kind, data.x, data.y, null, null);
            if (data.name) entity.name = data.name;
            if (data.spriteName) entity.spriteOverride = data.spriteName;
        }
        else if (data.type === Types.EntityTypes.TRAP) {
        }
        else if (data.type === Types.EntityTypes.NODE) {
            entity = this.addNode(data.kind, data.x, data.y);
            entity.level = data.level || 1;
            if (data.name) entity.name = data.name;
            if (data.spriteName) entity.spriteOverride = data.spriteName;
            if (data.weaponType) entity.weaponType = data.weaponType;
            entity.setDrops();
        }
        return entity;
    }

    spawnEntities(map) {
        const self = this;

        Object.values(self.map.spawnEntities || {}).forEach(function (data) {
            self.createEntity(data);
        });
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

    addBlock(kind, x, y, area, blockName) {
        // Every placed entity sits on the centre of its tile (x/y is an
        // entity's centre point), same as _addNpc() below.
        const pos = Utils.fixGridPosition(G_TILESIZE, x, y);
        const block = new Block(
            ++this.entityCount,
            kind,
            pos.x,
            pos.y,
            this.map,
            area,
            blockName,
        );

        this.addEntity(block);
        this.blocks.set(block.id, block);
        return block;
    }

    addMob(kind, x, y, area) {
        // Snap to the tile centre (see addBlock()).
        const pos = Utils.fixGridPosition(G_TILESIZE, x, y);
        const mob = new Mob(
            ++this.entityCount,
            kind,
            pos.x,
            pos.y,
            this.map,
            area
        );
        mob.mobAI = this.mobAI;

        this.addEntity(mob);
        this.mobs.set(mob.id, mob);

        this.world.mobCallback.setCallbacks(mob);

        return mob;
    }

    _addNpc(NpcClass, targetMap, kind, x, y) {
        const pos = Utils.fixGridPosition(G_TILESIZE, x, y);
        const npc = new NpcClass(
            ++this.entityCount,
            kind,
            pos.x,
            pos.y,
            this.map
        );

        this.addEntity(npc);
        targetMap.set(npc.id, npc);

        return npc;
    }

    addNpcStatic(kind, x, y) {
        return this._addNpc(NpcStatic, this.npcs, kind, x, y);
    }

    addNpcMove(kind, x, y) {
        return this._addNpc(NpcMove, this.npcplayers, kind, x, y);
    }

    addItem(item) {
        this.addEntity(item);
        this.items.set(item.id, item);

        return item;
    }

    addNode(kind, x, y, level, type) {
        // Snap to the tile centre (see addBlock()).
        const pos = Utils.fixGridPosition(G_TILESIZE, x, y);
        const node = new Node(
            ++this.entityCount,
            kind,
            pos.x,
            pos.y,
            this.map,
            level,
            type
        );

        this.addEntity(node);
        return node;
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

    createItem(itemRoom, x, y) {
        const id = ++this.entityCount;
        let item = null;

        let type = Types.EntityTypes.ITEM;
        if (ItemTypes.isLootItem(itemRoom.itemKind))
            type = Types.EntityTypes.ITEMLOOT;
        item = new Item(type, id, itemRoom, x, y, this.map);
        this.addItem(item);

        return item;
    }

    addStaticItem(map, item) {
        const self = this;

        item.isStatic = true;
        item.onRespawn(() => self.addItem(item));

        return self.addItem(item);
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

    getEntitiesByPosition(x, y) {
        const entities = [];
        this.forEachEntity(function (e) {
            if (e.x === x && e.y === y) entities.push(e);
        });
        return entities;
    }

    isCharacterAt(x, y) {
        return this.entitygrid[y][x] === 1;
    }

    isMobAt(x, y) {
        let result = false;
        this.forEachMob(function (mob) {
            const pos = mob.getLastPosition();
            if (x === pos[0] && y === pos[1]) result = true;
        });
        return result;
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

    getEntitySpatialCount(entity, range, conditional) {
        return this.getEntityAroundSpatial(entity, range, conditional).length;
    }

    getEntityAroundSpatial(entity, range, conditional) {
        const r = range || 1;
        const gx = ~~(entity.x / G_TILESIZE);
        const gy = ~~(entity.y / G_TILESIZE);

        const entities = [];
        const def_conditional = function (e1, e2) {
            return e1 !== e2;
        };
        conditional = conditional || def_conditional;
        const group = this.getSpatialEntities([gx - r, gy - r, gx + r, gy + r]);
        for (const e2 of group) {
            if (conditional(entity, e2)) {
                entities.push(e2);
            }
        }
        return entities;
    }

    getEntityCount(group, e1, range, conditional) {
        return this.countEntityAround(group, e1, range, conditional);
    }

    countEntityAround(group, e1, range, conditional) {
        range *= G_TILESIZE;
        conditional =
            conditional ||
            function (e1, e2) {
                return e1 !== e2;
            };
        const compare = function (e1, e2) {
            return (
                Math.abs(e2.x - e1.x) <= range &&
                Math.abs(e2.y - e1.y) <= range &&
                conditional(e1, e2)
            );
        };
        let count = 0;
        if (Array.isArray(group)) {
            for (const e2 of group) {
                if (compare(e1, e2)) count++;
            }
        } else if (group instanceof Map) {
            for (const e2 of group.values()) {
                if (compare(e1, e2)) count++;
            }
        } else {
            Utils.forEach(group, function (e2) {
                if (compare(e1, e2)) count++;
            });
        }
        return count;
    }

    getEntityAround(group, e1, range, conditional) {
        range *= G_TILESIZE;
        const entities = [];
        conditional =
            conditional ||
            function (e1, e2) {
                return e1 !== e2;
            };
        const compare = function (e1, e2) {
            return (
                Math.abs(e2.x - e1.x) <= range &&
                Math.abs(e2.y - e1.y) <= range &&
                conditional(e1, e2)
            );
        };
        if (Array.isArray(group)) {
            for (const e2 of group) {
                if (compare(e1, e2)) entities.push(e2);
            }
        } else {
            if (group instanceof Map) {
                for (const e2 of group.values()) {
                    if (compare(e1, e2)) entities.push(e2);
                }
            } else {
                Utils.forEach(group, function (e2) {
                    if (compare(e1, e2)) entities.push(e2);
                });
            }
        }
        return entities;
    }

    getEntitiesAround(entity, range) {
        const x = ~~(entity.x / G_TILESIZE);
        const y = ~~(entity.y / G_TILESIZE);
        const r = range;
        const entities = this.getSpatialEntities([x - r, y - r, x + r, y + r]);
        return this.getEntityAround(entities, entity, r);
    }

    getCharactersAround(entity, range) {
        return this.getEntitiesAround(entity, range).filter(
            (e) => e !== entity && e instanceof Character
        );
    }

    getMobsAround(entity, range) {
        return this.getEntitiesAround(entity, range).filter(
            (e) => e instanceof Mob
        );
    }

    getPlayerAround(entity, range) {
        return this.getEntitiesAround(entity, range).filter(
            (e) => e instanceof Player
        );
    }

    getAroundCount(entities, entity, range) {
        return this.countEntityAround(entities, entity, range);
    }

    getEntityAroundCount(entity, range) {
        return this.getEntitiesAround(entity, range).length;
    }

    getPlayerAroundCount(entity, range) {
        return this.getPlayerAround(entity, range).length;
    }

    getPartyAround(entity, range) {
        if (!entity.party) return [];
        return this.getEntityAround(entity.party.players, entity, range);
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
    _tileKey(x, y) {
        return ~~(y / G_TILESIZE) * 65536 + ~~(x / G_TILESIZE);
    }

    claimTile(entity, x, y) {
        const key = this._tileKey(x, y);
        if (entity.claimKey === key) return;
        this.releaseClaim(entity);
        let set = this.tileClaims.get(key);
        if (!set) {
            set = new Set();
            this.tileClaims.set(key, set);
        }
        set.add(entity);
        entity.claimKey = key;
    }

    releaseClaim(entity) {
        const key = entity.claimKey;
        if (key == null) return;
        const set = this.tileClaims.get(key);
        if (set) {
            set.delete(entity);
            if (set.size === 0) this.tileClaims.delete(key);
        }
        entity.claimKey = null;
    }

    // The entity (other than `except`) heading to the tile at pixel (x, y), or
    // null. A claim only counts while its owner is alive and still on a path;
    // stale ones (an owner that died or was removed mid-path) are dropped here.
    getTileClaim(x, y, except) {
        const key = this._tileKey(x, y);
        const set = this.tileClaims.get(key);
        if (!set) return null;
        let found = null;
        for (const e of set) {
            const valid =
                e.claimKey === key &&
                !e.isDead &&
                typeof e.isMovingPath === 'function' &&
                e.isMovingPath() &&
                this.entities.get(e.id) === e;
            if (!valid) {
                set.delete(e);
                if (e.claimKey === key) e.claimKey = null;
                continue;
            }
            if (e !== except && !found) found = e;
        }
        if (set.size === 0) this.tileClaims.delete(key);
        return found;
    }

    spaceEntityRandomApart(dist, callback_func, entities, entity, threshold) {
        entities = entities || this.entities;
        threshold = threshold || 100;
        let pos = null;
        let count = 1;
        const param = entity && entity.collision ? entity.collision : null;
        let iter = 0;

        while (count > 0 && iter < threshold) {
            if (callback_func) {
                pos = callback_func(param);
                count = pos ? this.getAroundCount(entities, pos, dist) : 0;
            }
            iter++;
        }
        return pos;
    }

    isGridPositionEmpty(x, y) {
        if (G_DEBUG) console.info('isGridPositionEmpty: x=' + x + ',y=' + y);
        if (this.map.isColliding(x, y)) return false;

        const pos = { x: x, y: y };
        const entities = this.getEntitiesAround(pos, 1);
        if (entities.length === 0) return true;
        for (const entity of entities) {
            if (entity.isOverPosition(pos.x, pos.y)) return false;
        }
        return true;
    }
}

export default MapEntities;
