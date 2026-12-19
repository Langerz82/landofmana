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

// Converted from AMD (define) + Class.extend to a native ES6 module/class.
import fetchJson from '../lib/fetchjson.js';
import { loadMapText } from '../clientdata.js';
import { installMapObjects } from './mapobjects.js';
import { installMapQueries } from './mapqueries.js';
import { installMapCamera } from './mapcamera.js';
/* global log, game */


// Map's own behavior is split across mixin modules for readability - none of these
// are subclasses/separate instances, just Map's own methods living in separate
// files, all merged onto Map.prototype below:
// - installMapObjects (mapobjects.js): doors/checkpoints/camera-area/high-tile/
//   animated-tile lookups, parsed out of this same map<N>.json payload as the
//   tile/collision data below (see loadMapData()).
// - installMapQueries (mapqueries.js): grid/collision/bounds queries, operating
//   directly on this map's own width/height/tile/collision grids.
// - installMapCamera (mapcamera.js): the render-grid/scroll-window/camera-bounds
//   logic formerly on a separate MapCamera class (itself formerly MapContainer,
//   before this file's own directory move). Does no loading of its own - see its
//   own header comment - map<N>.json is fetched once, directly by this class (see
//   _loadMapJson()/loadMapData() below), and mapcamera.js's render-grid setup and
//   its ready() signal are simply called from loadMapData() once that data has
//   parsed.
export default class GameMap {
    constructor(game, mapIndex, mapName) {
        this.game = game;
        this.mapIndex = mapIndex;
        this.mapName = mapName;

        // "Have I parsed my own map<N>.json yet" - tileDataLoaded (tile/collision
        // grids only, set at the end of _initMap()) and isLoaded (that plus
        // doors/checkpoints/camera-area/high/animated, since they all now come out
        // of that same payload - see loadMapData()/_initMapObjects()). Named
        // tileDataLoaded rather than this class's old plain `mapLoaded` to leave
        // that name free for mapcamera.js's own field below - a different,
        // camera-level "has my render-grid setup (_finishCameraLoading()) run"
        // signal that external code already depends on under that exact name (see
        // mapcamera.js's own header comment for why the two can't just share it
        // now that they're fields of the same merged object).
        this.tileDataLoaded = false;
        this.isLoaded = false;
        this.tilesetsLoaded = false;

        // Safe empty defaults so isDoor/getDoor/isHighTile/isAnimatedTile/
        // getCurrentCheckpoint/getCurrentCameraArea (mapobjects.js) - and
        // mapcamera.js's own _updateScrollBounds()/_updateGrid(), which read
        // currentCameraArea straight off this object - never see `undefined`
        // and throw, even if something reaches in before loadMapData() below has
        // actually resolved.
        this.doors = [];
        this.checkpoints = [];
        this.camera = [];
        this.high = {};
        this.animated = {};
        this.currentCameraArea = null;
        this._prevCameraAreas = [];

        // mapcamera.js's own field defaults (render-grid arrays, mapLoaded/
        // gridReady) - it does no loading of its own anymore, see its own header
        // comment.
        this._initCamera();

        // Load the map's data. Always finishes asynchronously, so a caller's
        // `.ready(fn)` registered right after `new GameMap(...)` is in time.
        this._loadMapJson();
    }

    loadMapData(data) {
        this.data = data;
        this._initMap(this.data);
        this._generate();
        this.tileDataLoaded = true;
        // doors/checkpoints/camera-areas/high/animated-tile data used to come from
        // a separate map<N>_GO.json zip entry, fetched independently (see
        // mapobjects.js's own header comment for why that lived here at all). Those
        // files no longer exist - map<N>.json (this same `data`) now carries that
        // data too, so this reuses the payload already parsed above instead of a
        // second fetch.
        this.loadMapObjectsData(this.data);
        // mapcamera.js's render-grid setup (scroll bounds/grid allocation) and
        // its early ready() signal - see its own header comment for why both
        // trigger from here now, rather than from a separate zip-download
        // completion.
        this._finishCameraLoading();
        this._isDataReady();
        this._initTilesets();
    }

    loadMapObjectsData(data) {
        this._initMapObjects(data);
    }

    // Loads the map's data, kicked off once from the constructor: the game server's pushed copy if there is one (clientdata.js), else this
    // build's own json file (_loadMapJsonLocal()).
    _loadMapJson() {
        const self = this;
        const mapFile =
            this.mapName.indexOf('/') >= 0
                ? this.mapName + '.json'
                : this.mapName + '/' + this.mapName + '.json';
        // The game server's version of this map when it pushed newer files
        // (clientdata.js) -- asked for now if its zip couldn't be used;
        // otherwise, or if that fails, this build's own (_loadMapJsonLocal()).
        loadMapText(mapFile)
            .catch(function (err) {
                console.warn('Map ' + mapFile + ' from the game server not used (' + err + ').');
                return null;
            })
            .then(function (text) {
                if (text === null) {
                    self._loadMapJsonLocal();
                    return;
                }
                let data;
                try {
                    data = JSON.parse(text);
                } catch (err) {
                    console.warn('Map ' + mapFile + ' from the game server is not valid json: using the built-in one.');
                    self._loadMapJsonLocal();
                    return;
                }
                try {
                    self.loadMapData(data);
                } catch (err) {
                    console.error('Failed to set up map ' + self.mapName + ': ' + err);
                }
            });
    }

    // This build's own copy of the map: its json file (shared/maps/<folder>/<name>.json), downloaded
    // via the shared fetchJson helper, which adds the cache-busting params. A sectional map's part
    // is listed with its folder ("map2/map2_0_0" -> maps/map2/map2_0_0.json); any other map lives in its
    // own folder (maps/map2/map2.json).
    _loadMapJsonLocal() {
        const self = this;
        const name =
            this.mapName.indexOf('/') >= 0
                ? this.mapName + '.json'
                : this.mapName + '/' + this.mapName + '.json';
        fetchJson('./shared/maps/' + name)
            .then(function (data) {
                self.loadMapData(data);
            })
            .catch(function (err) {
                // Without loadMapData() nothing waiting on this map's data ever
                // fires (mapcamera.js's allReady()), leaving the player stuck
                // mid-transition -- so at least make it visible.
                console.error('Failed to load map data for ' + self.mapName + ': ' + err);
            });
    }

    // Fires once this map's own tile/collision + doors/checkpoints/camera-area/
    // high/animated data has all finished loading. Purely internal plumbing -
    // nothing outside this class registers a callback here. mapcamera.js's
    // reloadMaps()/_armAllReady() use it to know when it's safe to build the
    // render grid and fire the externally-visible allReady() signal. Named
    // distinctly from mapcamera.js's own ready()/_isReady() (a different,
    // earlier signal - see that file's own header comment) now that both live on
    // the same merged object.
    _isDataReady() {
        this.isLoaded = true;
        if (this._dataReadyCallback) {
            this._dataReadyCallback(this);
        }
    }

    _onDataReady(f) {
        this._dataReadyCallback = f;
    }

    _generate() {
        this._generateCollisionGrid();
        this._generateTileGrid();
    }

    _initTilesets() {
        this.tilesetCount = 1;
        this._loadTilesets();
    }

    _initMap(map) {
        this.width = map.width;
        this.height = map.height;
        this.tileData = map.data;
        this.collisionData = map.collision;
        // mapcamera.js no longer loads any map JSON itself (see its own header
        // comment) - its widthX/heightY getters read this.tilesize straight off
        // this same object instead, so it's captured here alongside width/height
        // even though nothing in this class itself uses the raw tile pixel size.
        this.tilesize = map.tilesize;
        // split map sections: where this file's top-left tile sits in the full map (0 for whole maps);
        // the HUD adds it to the player's tile position
        this.worldX = map.worldX || 0;
        this.worldY = map.worldY || 0;
    }

    // doors/checkpoints/camera-areas/high/animated-tile flags - formerly
    // MapCamera._initMap()'s job (see mapcamera.js's own comment on the
    // fields it kept). _getDoors/_getCheckpoints/_getCameraArea are mapobjects.js
    // mixin methods (installed onto Map.prototype below).
    _initMapObjects(map) {
        this.high = {};
        for (let h of map.high) {
            this.high[h] = true;
        }

        this.animated = map.animated;
        this.doors = this._getDoors(map);
        this.checkpoints = this._getCheckpoints(map);
        this.camera = this._getCameraArea(map);

        // Reset rather than carry over from whatever map was loaded before - a new
        // Map instance is only ever constructed for a genuine map change (a
        // same-map teleport reuses this same already-loaded instance, see
        // gamemovement.js's teleportMaps() comment), so this only ever resets on
        // an actual map change, matching the old MapContainer._initMap() behavior.
        this.currentCameraArea = null;
        // Paired with currentCameraArea above - getCurrentCameraArea()
        // (mapobjects.js) uses this to tell a freshly-entered cameraArea apart
        // from one the player was already standing in, so it must not carry Area
        // references from the previous map's (rebuilt) `this.camera` array into
        // this one.
        this._prevCameraAreas = [];
    }

    // TODO
    _loadTilesets() {
        this.tilesets = game.renderer.tilesets;
        this.tilesetsLoaded = true;
    }

    tileIndexToGridPosition(tileNum) {
        let x = 0,
            y = 0;

        const getX = function (num, w) {
            if (num === 0) {
                return 0;
            }
            return num % w === 0 ? w - 1 : (num % w) - 1;
        };

        tileNum -= 1;
        x = getX(tileNum + 1, this.width);
        y = Math.floor(tileNum / this.width);

        return {
            x: x * TILESIZE,
            y: y * TILESIZE
        };
    }

    GridPositionToTileIndex(x, y) {
        return y * this.width + x;
    }

    _generateCollisionGrid() {
        this.collision = new Array(this.height);
        for (let i = 0; i < this.height; ++i) {
            this.collision[i] = new Uint8Array(
                this.collisionData.slice(i * this.width, (i + 1) * this.width)
            );
        }
        delete this.collisionData;
        log.debug('Collision grid generated.');
    }

    _generateTileGrid() {
        this.tile = new Array(this.height);
        for (let i = 0; i < this.height; ++i) {
            const arr = this.tileData.slice(
                i * this.width,
                (i + 1) * this.width
            );
            this.tile[i] = arr;
        }
        delete this.tileData;
        log.debug('tile grid generated.');
    }

    // Single-cell, grid-coordinate collision check. Named isCollidingCell (not
    // isColliding) so it doesn't collide with mapqueries.js's isColliding(x, y) below -
    // that one is Map's public, pixel-coordinate, multi-corner collision API (the shape
    // every external caller - game.currentMap.isColliding(x,y) and friends - and even
    // the isomorphic entity-movement code's `this.map.isColliding(x,y)` on the server
    // side already expect), and it's installed onto this same prototype. Used
    // internally by mapqueries.js's isCollidingGrid(gx, gy).
    isCollidingCell(gx, gy) {
        // no grid yet (map still loading, e.g. mid-teleport): blocked
        const row = this.tileDataLoaded && this.collision ? this.collision[gy] : null;
        return !row || row[gx] === 1;
    }
}

installMapObjects(GameMap.prototype);
installMapQueries(GameMap.prototype);
installMapCamera(GameMap.prototype);
