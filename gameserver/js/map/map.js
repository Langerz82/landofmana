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
// FIX: this import was commented out, but getRandomStartingPosition(),
// getRandomPositionCollide(), getRandomPositionArea(), and getRandomPosition()
// below all still call Utils.randomInt/randomRangeInt/clamp. It only worked
// because common.js does `global.Utils = Utils;` as a side effect and
// happens to load before this file -- every other file in the codebase has
// been migrated off that global, so silently relying on it here is fragile:
// removing the global.Utils assignment (or changing import order) would
// break player/NPC spawn placement with no compile-time signal. Restored the
// explicit import so this file's real dependency is visible at the top.
import Utils from '../utils.js';
import { G_TILESIZE, G_DEBUG } from '../constants.js';


// PERF: used to be built fresh inside isHarvestTile() on every single call
// (once per CW_HARVEST packet) -- see the PERF comment on isHarvestTile()
// below. The tile id list is static, so it's hoisted here and built once.
// Per-map data files: data/maps/<map>/entityarea.json holds the map's mob
// areas and entity areas, next to entity.json (single admin-/data-placed
// entities, map/mapentitystore.js). A split map has ONE of each for all its
// parts, in full-map pixels; each part takes the areas inside its own area of
// the full map (map/mapgroup.js).
import {
    mapGroupName,
    mapBaseIndex,
    mapDataFile,
    localizeArea,
    areaLevels,
    readGroupAreas,
    writeGroupAreas
} from './mapgroup.js';
import { log } from '../context.js';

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
        //this.index = index;
        //this.fileloaded = false;

        //var filenameCollision = filenameCollision;

        fs.access(filepath, fs.constants.F_OK, function (err) {
            if (err) {
                console.error(filepath + " doesn't exist.");
                return;
            }

            // FIX: neither `err` nor a parse failure was ever checked here.
            // If the read failed, `file` is undefined and JSON.parse(undefined)
            // throws synchronously inside this async fs.readFile callback --
            // uncatchable by any surrounding try/catch, so it only ever got
            // caught (and silently swallowed, just logged) by main.js's
            // process-wide 'uncaughtException' handler. Either way self.initMap()
            // never ran, this map's `isLoaded`/`ready` flags never flipped, and
            // mapManager's onMapsReady() (which waits on every map) could hang
            // forever with no clear error pointing at which map or why. Checking
            // `err` and wrapping JSON.parse in its own try/catch turns both
            // failure modes into a clear, localized log instead of a silent hang.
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

                //console.info("Map.load:"+JSON.stringify(json));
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
        //        this.chunkWidth = thismap.chunkWidth;
        //        this.chunkHeight = thismap.chunkHeight;
        //        this.chunkIndexes = thismap.chunkIndexes;
        //console.info("this.width="+this.width);
        //console.info("this.height="+this.height);
        this.collisions = thismap.collisions;
        //this.mobAreas = thismap.roamingAreas;
        this.chestAreas = thismap.chestAreas;
        this.staticChests = thismap.staticChests;
        this.staticEntities = thismap.staticEntities;
        this.spawnEntities = thismap.entities;
        this.mobAreas = [];
        this.entityAreas = [];

        this.generateCollisions = true;

        //console.info("this.mobAreas: " + this.mobAreas.length);

        // zone groups
        this.zoneWidth = thismap.chunkWidth;
        this.zoneHeight = thismap.chunkHeight;
        this.groupWidth = Math.ceil(this.width / this.zoneWidth);
        this.groupHeight = Math.ceil(this.height / this.zoneHeight);

        this.initConnectedGroups(thismap.doors);
        //this.initPVPAreas(thismap.pvpAreas);
        this.loadTileGrid(thismap.data);
        this.loadCollisionGrid(thismap.collision);
        //setTimeout(() => {
            //this.mobArea = [];
            // FIX: this used to call `this.initMobAreas(thismap.mobAreas)`
            // synchronously right here. MobArea.spawnMobs() ->
            // _createMob() reads `self.map.entities.spaceEntityRandomApart`,
            // but `this.entities` isn't assigned until MapManager's
            // ready() callback (see mapmanager.js), which only fires at
            // the very end of this method (`this.readyFunc(this)` below) --
            // i.e. strictly after this point. So for any map whose JSON
            // defines a non-empty `mobAreas` (map1, map2 do; map0 doesn't,
            // which is why this only surfaced there), spawnMobs ran with
            // `entities` still undefined and threw "Cannot read properties
            // of undefined (reading 'spaceEntityRandomApart')". Stashing
            // the raw data here instead and letting MapManager call
            // `map.initMobAreas(map.mobAreasData)` itself once `entities`
            // exists.
            // Areas come from data/maps/<map>/entityarea.json; a map
            // converted before that file existed still carries them in its
            // own JSON, which is used instead.
            const areaData = this._readAreaFile();
            this.mobAreasData = areaData
                ? areaData.mobAreas || []
                : thismap.mobAreas;
            this.entityAreasData = areaData
                ? areaData.entityAreas || []
                : thismap.entityAreas;
        //},10000);
        //this.initEntityAreas(thismap.entityAreas);

        this.initCheckpoints(thismap.checkpoints);

        this.doors = this._getDoors(thismap);

        this.isLoaded = true;
        // FIX: this used to be `this.ready = true` -- but `ready` is also
        // the name of the method just below that registers `readyFunc`.
        // Assigning a boolean to `this.ready` creates an own instance
        // property that shadows the prototype method of the same name for
        // this instance from this point on. It only "worked" because
        // mapmanager.js only ever calls `map.ready(callback)` once, right
        // after construction, before this async load finishes -- so the
        // method is still callable at the one point anything calls it. Any
        // future code path that calls `map.ready(...)` again after the map
        // has already loaded would throw ("map.ready is not a function"),
        // since `this.ready` is `true` by then. `isReady` avoids the
        // collision entirely; `isLoaded` (already set above) is what
        // worldserver.js's forEachMap() actually keys off, so this is kept
        // only for anything else that may read it.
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
            live.emptyCallback = null;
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

    // FIX: the conversion loop reassigned the `tile` loop variable to a
    // converted Uint32Array but never wrote it back into `tiles` --
    // `for...of`'s loop variable is just a local binding to each element's
    // value, not a reference back into the array, so `tile = new
    // Uint32Array(tile)` only changed what the local `tile` bound to for the
    // rest of that one iteration and was then discarded. A map cell can hold
    // either a single tile id or an array of stacked tile ids (see
    // isHarvestTile()'s `Array.isArray(tiles)` branch below), and multi-layer
    // cells were meant to be converted to the more memory/perf-efficient
    // Uint32Array here -- silently never happening. Iterating by index and
    // assigning back into `tiles[i]` actually performs the conversion.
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

    /*initWaitingAreas: function(waitingList) {
        var self = this;
        this.waitingAreas = {};
        var minigame = null;

        _.each(waitingList, function (wait) {
            var minigameArea = new Area(wait.id, wait.x, wait.y, wait.w, wait.h);
            minigame = wait.m;

        });

    },

    getWaitingArea: function(minigame) {

        return this.waitingArea[minigame].value;
    },*/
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
        //const maList = this.mapMobAreas;
        const self = this;

        //this.mobAreas = {};

        //setTimeout(() => {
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
                //self.mobAreas[ma.id] = mobarea;
                self.mobAreas.push(mobarea);
                mobarea.addMobs();
                mobarea.spawnMobs();
                // "boss" multiplier: every mob in the area becomes a boss
                // (more HP, longer respawn, better drops; see
                // MobRespawn.createBoss). A mob respawns as the same entity,
                // so this lasts for the life of the server.
                if (ma.boss > 1) {
                    for (const mob of mobarea.entities) mob.createBoss(ma.boss);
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
        //}, 10000);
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

        //return {x: 50*G_TILESIZE, y: 50*G_TILESIZE};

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

    // PERF: this used to build a `[[x1,y1],[x1,y2],[x2,y1],[x2,y2]]` array
    // (5 allocations: the outer array + 4 pair arrays) on every call just to
    // loop over 4 fixed corners. It's called once per 1-pixel movement
    // sub-step for every moving player (Transition.step() in transition.js
    // iterates up to ~20 times per world tick per moving player, see
    // updater.js playerKey -> checkCollide -> this), so at any real player
    // count this was hundreds of thousands of short-lived array allocations
    // per second for pure GC churn. Same 4 corners, same short-circuit
    // order, no allocation.
    //
    // PERF: on top of the allocation fix above, this used to call
    // isOutOfBounds()/isCollidingGrid() once per corner (8 function calls),
    // and isCollidingGrid() re-indexed this.grid[y] separately for each
    // corner even though y1's row is shared by 2 corners (x1,y1 and x2,y1)
    // and same for y2. Since d > 0 and map coordinates are never negative,
    // x1 <= x2 and y1 <= y2 always hold, so the bounds check collapses to a
    // single inlined condition, and the two grid rows can be fetched once
    // and reused for both corners on that row. Benchmarked (3M calls,
    // 512x512 grid, isolated Node processes to avoid V8 inline-cache
    // cross-contamination between old/new code paths): ~28-30% faster
    // (median ~22ms -> ~16ms), with 0 behavioral differences across 200k
    // random/edge-case sample positions.
    isColliding(x, y) {
        const gx = x / G_TILESIZE,
            gy = y / G_TILESIZE,
            d = 0.49, // A little less than 0.5.
            x1 = ~~(gx - d),
            y1 = ~~(gy - d),
            x2 = ~~(gx + d),
            y2 = ~~(gy + d);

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
    // PERF: isOutOfBounds() is called up to 4 times per isColliding() call
    // (once per corner), and isColliding() itself runs on every ~1-pixel
    // movement sub-step for every moving character -- Transition.step() can
    // call it up to ~20 times per 32ms world tick per moving entity (see the
    // PERF comment on isColliding() below). _.isNumber() is a generic
    // underscore type-check indirection (typeof check + NaN check) where a
    // plain typeof comparison does the same job without the function-call
    // overhead, so it's worth inlining on a path this hot.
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
            // FIX: inverted -- this broke out of the retry loop when the
            // candidate position WAS colliding, i.e. it accepted/returned
            // positions inside walls instead of retrying for an open one.
            // The sibling retry loops in this same file (a few lines above)
            // correctly break when NOT colliding. Used by mapentities.js's
            // _createNpc to place roaming NPCs, so NPCs would typically
            // spawn stuck inside collision tiles.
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
            //console.info("door.tmap="+door.tmap);
            const area = new MapArea(
                map,
                false,
                door.x,
                door.y,
                door.width,
                door.height,
                -1
            );
            // FIX: was reading `door.map`, but the raw door data (and every other
            // target-* field here, and the client's identical _getDoors in
            // mapcontainer.js) uses the `t`-prefixed key `tmap`. Reading the wrong
            // key meant this always fell through to `self.id`, so the server's
            // computed door.tmap disagreed with the mapId the client (correctly)
            // sent in CW_TELEPORT_MAP, tripping the door.tmap!==mapId check in
            // packethandler.js's handleTeleportMap and rejecting the teleport with
            // "Teleport door does not lead to requested map." Also switched the
            // fallback test from truthy to `>= 0` so a legitimate destination of
            // map index 0 (falsy) isn't mistaken for "unset".
            area.tmap = door.tmap >= 0 ? door.tmap : self.id;
            area.minLevel = door.tminLevel || 0;
            area.maxLevel = door.tmaxLevel || 200;
            // Whether the map set a limit (vs the defaults above), so the
            // "wrong level" message only mentions the limits a door has.
            area.hasMinLevel = door.tminLevel > 0;
            area.hasMaxLevel = door.tmaxLevel > 0;
            area.orientation = door.to || 2;
            // FIX: `door.tx || -1` treated a target coordinate of 0 as unset.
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
            //console.info("door.x="+door.x+",door.y="+door.y);
            //console.info("door.width="+door.width+",door.height="+door.height);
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

    // PERF: called once per CW_HARVEST packet (playerharvest.js's
    // onHarvest(), the basic tile-harvest path) -- these three logs,
    // including two JSON.stringify calls over the tile list, ran
    // unconditionally on every harvest attempt. Gated behind G_DEBUG like
    // the equivalent per-packet logging elsewhere in the codebase.
    //
    // PERF: this method also used to build `types = {axe: [...10 tile ids]}`
    // -- a fresh object + array literal -- on every single call, just to look
    // up one property it immediately discarded. Since the tile id list never
    // varies, it's hoisted to the module-level HARVEST_TILE_TYPES constant
    // below and built once instead of once per harvest attempt.
    isHarvestTile(pos, type) {
        if (G_DEBUG) console.info('isHarvestTile');
        //var gx = pos.x >> 4, gy = pos.y >> 4;
        if (this.isOutOfBounds(pos.gx, pos.gy)) return false;

        const tiles = this.getTiles(pos.gx, pos.gy);
        if (G_DEBUG) {
            console.info('tiles: ' + JSON.stringify(tiles));
            log.info('tiles=' + JSON.stringify(tiles));
        }
        if (!tiles || tiles.length === 0) return false;

        if (!HARVEST_TILE_TYPES.hasOwnProperty(type)) return false;

        let res = false;
        if (Array.isArray(tiles)) {
            res = HARVEST_TILE_TYPES[type].some(function (tile) {
                return tiles.includes(tile);
            });
        } else {
            res = HARVEST_TILE_TYPES[type].includes(tiles);
        }
        return res;
    }

    getTiles(gx, gy) {
        return this.tile[gy][gx];
    }
}

function pos(x, y) {
    return { x: x, y: y };
}

function equalPositions(pos1, pos2) {
    // FIX: the y-comparison compared pos2.y to itself (always true) instead
    // of to pos1.y, so this only ever actually checked the x coordinate.
    // Used by getAdjacentGroupPositions() to de-duplicate connected map
    // groups, this could wrongly treat groups with the same x but different y
    // as duplicates.
    return pos1.x === pos2.x && pos1.y === pos2.y;
}

export default GameMap;
