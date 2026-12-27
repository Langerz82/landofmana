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

import fs from 'fs';

import Checkpoint from '../area/checkpoint.js';
import Area from '../area/area.js';
import MapArea from '../area/maparea.js';
import MobArea from '../area/mobarea.js';
import { sealUnreachableAreaGround, sealUnreachableMapGround } from './mapreachability.js';
import EntityArea from '../area/entityarea.js';
import Utils from '../../shared/server/serverutils.js';
import { G_TILESIZE, G_DEBUG } from '../core/constants.js';

import {
    mapGroupName,
    mapBaseIndex,
    mapDataFile,
    localizeArea,
    areaLevels,
    readGroupAreas,
    writeGroupAreas
} from './mapgroup.js';
import { log } from '../core/context.js';

const HARVEST_TILE_TYPES = {
    axe: [678, 679, 698, 699, 855, 875, 274, 275, 294, 295]
};

class GameMap {
    constructor(world, id, name, filepath, filenameCollision) {
        this.id = this.index = id;
        this.world = world;
        console.info(
            'filepath: ' + filepath + ',filenameCollision: ' + filenameCollision
        );
        const self = this;
        this.name = name;
        this.isLoaded = false;

        fs.access(filepath, fs.constants.F_OK, function (err) {
            if (err) {
                console.error(filepath + " doesn't exist.");
                return;
            }

            fs.readFile(filepath, function (err, file) {
                if (err) {
                    console.error(
                        'Map.load: failed to read ' +
                            filepath +
                            ': ' +
                            err.message
                    );
                    return;
                }

                let json;
                try {
                    json = JSON.parse(file);
                } catch (e) {
                    console.error(
                        'Map.load: failed to parse ' +
                            filepath +
                            ': ' +
                            e.message
                    );
                    return;
                }

                self.initMap(json);
                json = null;
            });
        });
        this.tilesize = G_TILESIZE;
    }

    initMap(thismap) {
        this.width = thismap.width;
        this.height = thismap.height;
        // Where this file sits in its full map (a split map's part; 0,0 for a
        // map that isn't split), in pixels -- worldX/worldY are in tiles
        // (tools/maps/generator/split.py). The map's data files are shared by
        // all its parts and use full-map positions (map/mapgroup.js).
        this.groupName = mapGroupName(this.name);
        this.baseIndex = mapBaseIndex(this.index);
        this.offsetX = (Number(thismap.worldX) || 0) * G_TILESIZE;
        this.offsetY = (Number(thismap.worldY) || 0) * G_TILESIZE;
        this.collisions = thismap.collisions;
        this.chestAreas = thismap.chestAreas;
        this.staticChests = thismap.staticChests;
        this.staticEntities = thismap.staticEntities;
        this.spawnEntities = thismap.entities;
        this.mobAreas = [];
        this.entityAreas = [];

        this.generateCollisions = true;

        // zone groups
        this.zoneWidth = thismap.chunkWidth;
        this.zoneHeight = thismap.chunkHeight;
        this.groupWidth = Math.ceil(this.width / this.zoneWidth);
        this.groupHeight = Math.ceil(this.height / this.zoneHeight);

        this.initConnectedGroups(thismap.doors);
        this.loadTileGrid(thismap.data);
        this.loadCollisionGrid(thismap.collision);
            const areaData = this._readAreaFile();
            this.mobAreasData = areaData
                ? areaData.mobAreas || []
                : thismap.mobAreas;
            this.entityAreasData = areaData
                ? areaData.entityAreas || []
                : thismap.entityAreas;

        this.initCheckpoints(thismap.checkpoints);

        this.doors = this._getDoors(thismap);

        this.isLoaded = true;
        this.isReady = true;
        this.readyFunc(this);
    }

    ready(f) {
        this.readyFunc = f;
    }

    // Adds an area an admin placed with /addarea (packets/admincommands.js):
    // spawns it now and appends it to data/maps/<map>/entityarea.json,
    // marked "admin": true. `kind` is 'mob' or 'entity'; `area` is in the
    // file's format (x/y/w/h in pixels; x/y the centre when `elipse`, else the
    // top-left), in this part's own coordinates -- it is saved in full-map
    // coordinates, the file being shared by all the parts of a split map
    // (map/mapgroup.js), with an id unique in that file. Returns the area as
    // saved.
    addAdminArea(kind, area) {
        const key = kind === 'mob' ? 'mobAreas' : 'entityAreas';
        const data = readGroupAreas(this.name) || { mobAreas: [], entityAreas: [] };
        const list = data[key];
        const saved = Object.assign(
            {
                // ids start at 1, as entity ids do
                id: list.reduce((m, a) => Math.max(m, Number(a.id) || 0), 0) + 1,
                // what it is, for whoever reads the file (unused by the game)
                caption: area.caption || 'admin_' + kind + '_area'
            },
            area,
            { x: area.x + this.offsetX, y: area.y + this.offsetY, admin: true }
        );
        list.push(saved);
        writeGroupAreas(this.name, data);
        const live = localizeArea(this, saved) ||
            Object.assign({}, saved, { x: area.x, y: area.y });
        this.sealAreaPockets([{ data: live, kind }]);
        if (kind === 'mob') this.initMobAreas([live]);
        else this.addEntityArea(live);
        return saved;
    }

    // Removes a mob ('mob') or entity ('entity') area by its id, for /delarea
    // (packets/admincommands.js): drops it from data/maps/<map>/
    // entityarea.json and from this map's live area list. The caller despawns
    // the area's entities (returned in `entities`, dead ones waiting to
    // respawn included). Returns null when neither the file nor the live map
    // has an area with that id, else { saved, live, entities }: `saved` is
    // the file entry (null if the file had none), `live` the running area.
    // (An area crossing a section edge also runs on the neighbouring part,
    // with the same id: that part keeps its share until the next restart.)
    removeArea(kind, id) {
        const key = kind === 'mob' ? 'mobAreas' : 'entityAreas';
        const data = readGroupAreas(this.name);
        let saved = null;
        const list = (data && data[key]) || [];
        const i = list.findIndex((a) => Number(a.id) === id);
        if (i >= 0) {
            saved = list.splice(i, 1)[0];
            writeGroupAreas(this.name, data);
        }

        const liveList = kind === 'mob' ? this.mobAreas : this.entityAreas;
        const li = liveList.findIndex((a) => a.id === id);
        const live = li >= 0 ? liveList.splice(li, 1)[0] : null;
        if (!saved && !live) return null;

        const entities = [];
        if (live) {
            for (const e of this.entities.entities.values())
                if (e.area === live) entities.push(e);
            live.entities = [];
        }
        return { saved, live, entities };
    }

    // data/maps/<map>/entityarea.json -> { mobAreas, entityAreas } of this
    // part: the areas inside its own area of the full map, in its own
    // coordinates (map/mapgroup.js localizeArea()). null if the map has no
    // file (or it can't be read).
    _readAreaFile() {
        const data = readGroupAreas(this.name);
        if (!data) return null;
        const mine = (list) =>
            list.map((a) => localizeArea(this, a)).filter((a) => a);
        const out = {
            mobAreas: mine(data.mobAreas),
            entityAreas: mine(data.entityAreas)
        };
        console.info(
            'Map ' + this.name + ': ' +
                out.mobAreas.length + ' of ' + data.mobAreas.length + ' mob areas, ' +
                out.entityAreas.length + ' of ' + data.entityAreas.length + ' entity areas from ' +
                mapDataFile(this.name, 'entityarea.json')
        );
        return out;
    }

    tileIndexToGridPosition(tileNum) {
        let x = 0;
        let y = 0;

        x = tileNum % this.width;
        y = Math.floor(tileNum / this.width);

        return { x: x * G_TILESIZE, y: y * G_TILESIZE };
    }

    GridPositionToTileIndex(x, y) {
        return y * this.width + x + 1;
    }

    loadTileGrid(tiles) {
        for (let i = 0; i < tiles.length; ++i) {
            if (tiles[i] instanceof Array) tiles[i] = new Uint32Array(tiles[i]);
        }
        this.tile = new Array(this.height);
        for (let i = 0; i < this.height; ++i) {
            const arr = tiles.slice(i * this.width, (i + 1) * this.width);
            this.tile[i] = arr;
        }
    }

    loadCollisionGrid(collisions) {
        this.grid = new Array(this.height);
        for (let i = 0; i < this.height; ++i) {
            this.grid[i] = new Uint8Array(
                collisions.slice(i * this.width, (i + 1) * this.width)
            );
        }
        collisions = null;
        console.info('Collision grid generated.');
    }

    GroupIdToGroupPosition(id) {
        const posArray = id.split('-');

        return pos(parseInt(posArray[0], 10), parseInt(posArray[1], 10));
    }

    forEachGroup(callback) {
        const width = this.groupWidth;
        const height = this.groupHeight;

        for (let x = 0; x < width; ++x) {
            for (let y = 0; y < height; ++y) {
                callback(x + '-' + y);
            }
        }
    }

    getGroupIdFromPosition(x, y) {
        const w = this.zoneWidth;
        const h = this.zoneHeight;
        const gx = Math.floor(x / w);
        const gy = Math.floor(y / h);

        return gx + '-' + gy;
    }

    getAdjacentGroupPositions(id) {
        const self = this;
        const position = this.GroupIdToGroupPosition(id);
        const x = position.x;
        const y = position.y;
        // surrounding groups
        const list = [
            pos(x - 1, y - 1),
            pos(x, y - 1),
            pos(x + 1, y - 1),
            pos(x - 1, y),
            pos(x, y),
            pos(x + 1, y),
            pos(x - 1, y + 1),
            pos(x, y + 1),
            pos(x + 1, y + 1)
        ];

        // groups connected via doors
        Object.values(this.connectedGroups[id] || {}).forEach(function (position) {
            // don't add a connected group if it's already part of the surrounding ones.
            if (
                !list.some(function (groupPos) {
                    return equalPositions(groupPos, position);
                })
            ) {
                list.push(position);
            }
        });

        return list.filter(function (pos) {
            return !(
                pos.x < 0 ||
                pos.y < 0 ||
                pos.x >= self.groupWidth ||
                pos.y >= self.groupHeight
            );
        });
    }

    forEachAdjacentGroup(groupId, callback) {
        if (groupId) {
            this.getAdjacentGroupPositions(groupId).forEach(function (pos) {
                callback(pos.x + '-' + pos.y);
            });
        }
    }

    initConnectedGroups(doors) {
        const self = this;

        this.connectedGroups = {};
        Object.values(doors || {}).forEach(function (door) {
            const groupId = self.getGroupIdFromPosition(door.x, door.y);
            const connectedGroupId = self.getGroupIdFromPosition(
                door.tx,
                door.ty
            );
            const connectedPosition =
                self.GroupIdToGroupPosition(connectedGroupId);

            if (groupId in self.connectedGroups) {
                self.connectedGroups[groupId].push(connectedPosition);
            } else {
                self.connectedGroups[groupId] = [connectedPosition];
            }
        });
    }

    //Waiting Areas

    initEntityAreas(areas) {
        const self = this;
        Object.values(areas || {}).forEach(function (area) {
            self.addEntityArea(area);
        });
    }

    // Creates one entity area and spawns its entities. `area` is in the
    // converted map format (maps/<map>.json "entityAreas"): id, x, y, w, h,
    // elipse (x/y are then the centre), type (Types.EntityTypes id), kind,
    // count, name, level, durability, durabilityMax, weaponType,
    // spriteName, distanceApart. Also used for the entity areas saved in
    // data/maps/<map>/entity.json (map/mapentitystore.js).
    addEntityArea(area) {
        const self = this;
        const entityarea = new EntityArea(
            self,
            area.id,
            area.x,
            area.y,
            area.w,
            area.h,
            !!area.elipse,
        );
        // an ellipse cut by the edge of a split map's part (map/mapgroup.js)
        if (area.clip) entityarea.clip = area.clip;
        let data = {};
        if (area.type) data.type = area.type;
        // kind 0 is a real kind: only skip a missing one
        if (area.kind !== undefined && area.kind !== null) data.kind = area.kind;
        if (area.count) data.count = area.count;
        if (area.name) data.name = area.name;
        if (area.level) data.level = area.level;
        if (area.durability) data.durability = area.durability;
        if (area.durabilityMax) data.durabilityMax = area.durabilityMax;
        if (area.weaponType) data.weaponType = area.weaponType;
        if (area.spriteName) data.spriteName = area.spriteName;
        if (G_DEBUG) console.info("initEntityAreas data: "+JSON.stringify(data));
        const distApart = Number(area.distanceApart ?? 0) || 0;
        entityarea.addEntities(data, distApart);
        self.entityAreas.push(entityarea);
        return entityarea;
    }

    initMobAreas(mobAreas) {
        const self = this;

            Object.values(mobAreas || {}).forEach(function (ma) {
                // "level": "35" or "35-36"; an area without a usable one is skipped
                const lv = areaLevels(ma);
                if (!lv) {
                    console.error('Map ' + self.name + ': mob area ' + ma.id + ' has no usable "level" ("35" or "35-36"): ' +
                        JSON.stringify(ma.level) + ' -- not spawned.');
                    return;
                }
                const mobarea = new MobArea(
                    self,
                    ma.id,
                    ma.count,
                    lv.min,
                    lv.max,
                    ma.x,
                    ma.y,
                    ma.w,
                    ma.h,
                    ma.include,
                    // An ellipse in the map editor: x/y are its centre and
                    // w/h its diameters (see area/area.js).
                    !!ma.elipse,
                    -1,
                    ma.bonusDrop,
                    ma.kindWeight,
                    ma.levelWeight
                );
                // an ellipse cut by the edge of a split map's part
                // (map/mapgroup.js): set before it spawns anything
                if (ma.clip) mobarea.clip = ma.clip;
                self.mobAreas.push(mobarea);
                mobarea.addMobs();
                mobarea.spawnMobs();
                // "boss" multiplier: every mob in the area becomes a boss
                // (more HP, longer respawn, better drops; see
                // MobRespawn.createBoss). A mob respawns as the same entity,
                // so this lasts for the life of the server.
                if (ma.boss > 1) {
                    for (const mob of mobarea.entities) mob.respawner.createBoss(ma.boss);
                }
                // "spawnDelay": seconds a dead mob of this area waits before it
                // respawns, in place of its kind's own time (mobs.json
                // respawnMod x 30s) -- same name and unit as a mob's
                // spawnDelay in entity.json. Set after "boss", so it also wins
                // over the boss multiplier's longer respawn.
                const spawnDelay = Number(ma.spawnDelay);
                if (spawnDelay > 0) {
                    mobarea.spawnDelay = spawnDelay;
                    for (const mob of mobarea.entities)
                        mob.spawnDelay = spawnDelay * 1000;
                }
                // "aggro": 1 -- every mob in the area attacks players on
                // sight, whatever its kind's isAggressive (mobs.json) says --
                // e.g. map1's dungeons. "aggro": 0 -- none of them do, e.g.
                // map1's level 1 start village (they still fight back when
                // attacked). Missing: each mob's kind decides. Respawns reuse
                // the same entity, so this lasts too (mobai.js checkAggro
                // reads mob.isAggressive).
                if (ma.aggro !== undefined && ma.aggro !== null) {
                    mobarea.aggro = !!Number(ma.aggro);
                    for (const mob of mobarea.entities) mob.isAggressive = mobarea.aggro;
                }
            });
    }

    // Every walkable section of this map part that no one can walk into from a
    // door, edge door or checkpoint, nor teleport into (this.arrivals: where
    // the doors of every map land on this one, set by MapManager), becomes
    // collision on this server's grid and is logged (map/mapreachability.js).
    // MapManager calls it once all maps have loaded, before this map spawns
    // anything. Returns the number of tiles closed.
    sealUnreachableGround() {
        try {
            return sealUnreachableMapGround(this);
        } catch (e) {
            console.error('Map ' + this.name + ': unreachable ground check failed: ' + e.stack);
            return 0;
        }
    }

    // Walkable ground inside a mob or entity area that no door or checkpoint
    // leads to (a crater floor, the empty space round an interior room) is
    // turned into collision on this server's grid before the areas spawn, so
    // nothing is placed where it can't path out ("findPath - Error while
    // finding the path to ..."), and each case is logged to fix in the map
    // file (map/mapreachability.js). Called by MapManager before
    // initMobAreas/initEntityAreas with no argument (every area in the map's
    // area data), and by addAdminArea with the one new area as
    // [{ data, kind }]. Areas already running are only protected, never
    // closed. Returns the number of tiles closed.
    sealAreaPockets(added) {
        const wrap = (a, kind) => {
            const area = new Area(this, a.id, a.x, a.y, a.w, a.h, !!a.elipse);
            if (a.clip) area.clip = a.clip;
            return { area, kind, caption: a.caption };
        };
        const list = added
            ? added.map((e) => wrap(e.data, e.kind))
            : (this.mobAreasData || []).map((a) => wrap(a, 'mob'))
                  .concat((this.entityAreasData || []).map((a) => wrap(a, 'entity')));
        const live = (this.mobAreas || []).map((area) => ({ area, kind: 'mob', check: false }))
            .concat((this.entityAreas || []).map((area) => ({ area, kind: 'entity', check: false })));
        try {
            return sealUnreachableAreaGround(this, list.concat(live));
        } catch (e) {
            console.error('Map ' + this.name + ': unreachable area ground check failed: ' + e.stack);
            return 0;
        }
    }

    initCheckpoints(cpList) {
        const self = this;

        this.checkpoints = {};
        this.startingAreas = [];

        Object.values(cpList || {}).forEach(function (cp) {
            const checkpoint = new Checkpoint(
                self,
                cp.id,
                cp.x,
                cp.y,
                cp.w,
                cp.h
            );
            self.checkpoints[checkpoint.id] = checkpoint;
            if (cp.s === 1) {
                self.startingAreas.push(checkpoint);
            }
        });
    }

    getCheckpoint(id) {
        return this.checkpoints[id];
    }

    // Where a player lands on this map when nothing more specific is given:
    // a door without a destination tile (no x/y in the map editor), the
    // town warp, or an admin "/warp map". Uses the map's starting
    // checkpoints (checkpoints with s=1); a map without any falls back to
    // any of its checkpoints, so such a door still has somewhere to land.
    _getStartAreas() {
        if (this.startingAreas && this.startingAreas.length > 0)
            return this.startingAreas;
        return Object.values(this.checkpoints || {});
    }

    hasStartingPosition() {
        return this._getStartAreas().length > 0;
    }

    getRandomStartingPosition(area) {
        const areas = this._getStartAreas();
        const nbAreas = areas.length;
        const i = Utils.randomInt(nbAreas - 1);
        if (!area) area = areas[i];

        if (area) {
            const areaPos = area._getRandomPositionInsideArea.bind(area, 100);
            return this.entities.spaceEntityRandomApart(3, areaPos);
        } else {
            return null;
        }
    }

    isCollidingPoint(x, y) {
        const gx = Math.floor(x / G_TILESIZE),
            gy = Math.floor(y / G_TILESIZE);

        if (this.isOutOfBounds(gx, gy)) {
            return true;
        }

        if (this.isCollidingGrid(gx, gy)) {
            return true;
        }
        return false;
    }

    isColliding(x, y) {
        const gx = x / G_TILESIZE,
            gy = y / G_TILESIZE,
            d = 0.49, // A little less than 0.5.
            // (rounded down, as on the clients: ~~ would round -0.9 to 0 and let
            // players half a tile off the top and left edges)
            x1 = Math.floor(gx - d),
            y1 = Math.floor(gy - d),
            x2 = Math.floor(gx + d),
            y2 = Math.floor(gy + d);

        if (x1 < 0 || y1 < 0 || x2 >= this.width || y2 >= this.height)
            return true;

        const grid = this.grid,
            row1 = grid[y1],
            row2 = grid[y2];

        return (
            row1[x1] === 1 || row1[x2] === 1 || row2[x1] === 1 || row2[x2] === 1
        );
    }

    isCollidingGrid(x, y) {
        return this.grid[y][x] === 1;
    }

    /**
     * Returns true if the given position is located within the dimensions of the map.
     *
     * @returns {Boolean} Whether the position is out of bounds.
     */
    isOutOfBounds(x, y) {
        return (
            typeof x !== 'number' ||
            typeof y !== 'number' ||
            x < 0 ||
            x >= this.width ||
            y < 0 ||
            y >= this.height
        );
    }

    isValidPosition(x, y) {
        return (
            typeof x === 'number' &&
            typeof y === 'number' &&
            !this.isOutOfBounds(x, y) &&
            !this.isColliding(x, y)
        );
    }

    getRandomPositionCollide(collide) {
        collide = collide || [0, 0, 0, 0];
        const self = this;
        const pos = {};

        let tries = 0;
        do {
            pos.x = Utils.randomRangeInt(
                0 - collide[0],
                self.width - 1 - collide[2]
            );
            pos.y = Utils.randomRangeInt(
                0 - collide[1],
                self.height - 1 - collide[3]
            );
            if (self.isValidPosition(pos.x, pos.y)) break;
        } while (tries++ < 25);

        if (tries >= 25) {
            pos.x = -1;
            pos.y = -1;
            console.log('getRandomPosition()-tries=' + tries);
        }
        return pos;
    }

    getRandomPositionArea(x1, x2, y1, y2) {
        const pos = {};
        const ts = G_TILESIZE;

        x1 = Utils.clamp(0, this.width * ts, x1);
        x2 = Utils.clamp(0, this.width * ts, x2);
        y1 = Utils.clamp(0, this.height * ts, y1);
        y2 = Utils.clamp(0, this.height * ts, y2);

        let tries = 0;
        do {
            pos.x = Utils.randomRangeInt(x1, x2);
            pos.y = Utils.randomRangeInt(y1, y2);

            if (!this.isColliding(pos.x, pos.y)) break;
        } while (tries++ < 20);

        if (tries >= 20) {
            pos.x = -1;
            pos.y = -1;
            console.log('getRandomPosition()-tries=' + tries);
        }
        return pos;
    }

    getRandomPosition() {
        const self = this;
        const pos = {};

        let tries = 0;
        do {
            // Tile centre of a random tile (x/y is an entity's centre
            // point), so NPCs that roam here end up centred on a tile.
            pos.x =
                Utils.randomRangeInt(0, self.width - 1) * G_TILESIZE +
                (G_TILESIZE >> 1);
            pos.y =
                Utils.randomRangeInt(0, self.height - 1) * G_TILESIZE +
                (G_TILESIZE >> 1);
            if (!self.isColliding(pos.x, pos.y)) break;
        } while (tries++ < 20);

        if (tries >= 20) {
            pos.x = -1;
            pos.y = -1;
            console.log('getRandomPosition()-tries=' + tries);
        }
        return pos;
    }

    _getDoors(map) {
        const self = this;
        if (G_DEBUG) console.info(JSON.stringify(map.doors));
        const doors = [];
        Object.values(map.doors || {}).forEach(function (door) {
            door.width = door.width ? door.width : 1;
            door.height = door.height ? door.height : 1;
            const area = new MapArea(
                map,
                false,
                door.x,
                door.y,
                door.width,
                door.height,
                -1
            );
            area.tmap = door.tmap >= 0 ? door.tmap : self.id;
            area.minLevel = door.tminLevel || 0;
            area.maxLevel = door.tmaxLevel || 200;
            // Whether the map set a limit (vs the defaults above), so the
            // "wrong level" message only mentions the limits a door has.
            area.hasMinLevel = door.tminLevel > 0;
            area.hasMaxLevel = door.tmaxLevel > 0;
            area.orientation = door.to || 2;
            area.tx = door.tx >= 0 ? door.tx : -1;
            area.ty = door.ty >= 0 ? door.ty : -1;
            // edge door between map sections (see tools/maps/generator/map2gen/split4.py): the
            // destination keeps the player's position along the door -- tx/ty is where the door's
            // first tile leads, and every other tile of the door leads the same offset further on.
            area.rel = !!door.rel;
            doors.push(area);
        });
        if (G_DEBUG) console.info('return doors');
        return doors;
    }

    isDoor(x, y) {
        return (this.doors || []).find(function (door) {
            return door.contains({ x: x, y: y }) !== null;
        });
    }

    getDoor(entity) {
        return (this.doors || []).find(function (door) {
            return door.contains(entity);
        });
    }

    getSubCoordinate(x, y) {
        x = x % (this.chunkWidth * this.tilesize);
        y = y % (this.chunkHeight * this.tilesize);
        return [x, y];
    }

    getSubIndex(x, y) {
        return ~~(
            (y / (this.chunkHeight * this.tilesize)) * this.chunkHeight +
            x / (this.chunkWidth * this.tilesize)
        );
    }

    // The tool the tile at grid position `pos` is harvested with, or null.
    harvestToolAt(pos) {
        return Object.keys(HARVEST_TILE_TYPES).find((type) => this.isHarvestTile(pos, type)) || null;
    }

    isHarvestTile(pos, type) {
        if (G_DEBUG) console.info('isHarvestTile');
        if (this.isOutOfBounds(pos.gx, pos.gy)) return false;

        const tiles = this.getTiles(pos.gx, pos.gy);
        if (G_DEBUG) {
            console.info('tiles: ' + JSON.stringify(tiles));
            log.info('tiles=' + JSON.stringify(tiles));
        }
        if (!tiles || tiles.length === 0) return false;

        if (!Object.hasOwn(HARVEST_TILE_TYPES, type)) return false;

        // One tile id, or a Uint32Array of them where tiles are layered
        // (loadTileGrid()) -- not an Array, so Array.isArray() missed every
        // tree (always on top of a ground tile) and none could be harvested.
        if (typeof tiles === 'number')
            return HARVEST_TILE_TYPES[type].includes(tiles);
        return HARVEST_TILE_TYPES[type].some((tile) => tiles.includes(tile));
    }

    getTiles(gx, gy) {
        return this.tile[gy][gx];
    }
}

function pos(x, y) {
    return { x: x, y: y };
}

function equalPositions(pos1, pos2) {
    return pos1.x === pos2.x && pos1.y === pos2.y;
}

export default GameMap;
