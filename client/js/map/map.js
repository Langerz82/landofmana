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

import fetchJson from '../net/fetchjson.js';
import { loadMapText } from '../net/clientdata.js';
import '../serverflag.js';
import { mixin } from '../../shared/js/mixin.js';
import { readDoors } from '../../shared/js/map/mapdoors.js';
import MapQueries from '../../shared/js/map/mapqueries.js';
import { installMapObjects } from './mapobjects.js';
import { installMapCamera } from './mapcamera.js';
import { game } from '../context.js';
import log from '../log.js';

// How long to wait before each new try at a map that didn't download.
const RETRY_WAITS_MS = [1000, 3000, 6000];

// Map's methods are spread over several files, all added to Map.prototype below:
// - mapobjects.js: doors, checkpoints, camera areas, high and animated tiles.
// - shared/js/map/mapqueries.js: grid, collision and bounds queries, as on the gameserver.
// - mapcamera.js: the part of the map that is on screen (tile window, scrolling, camera bounds). It
//   loads nothing itself: loadMapData() below calls it once map<N>.json has been read.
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

        // The fields of mapcamera.js.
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
        // The same map<N>.json also has the doors, checkpoints, camera areas and high/animated
        // tiles.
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
                self._useMapData(data);
            });
    }

    // This build's own copy of the map: its json file (shared/maps/<folder>/<name>.json), downloaded
    // via the shared fetchJson helper, which adds the cache-busting params. A sectional map's part
    // is listed with its folder ("map2/map2_0_0" -> maps/map2/map2_0_0.json); any other map lives in its
    // own folder (maps/map2/map2.json).
    // tries: how many times it has failed before.
    _loadMapJsonLocal(tries = 0) {
        const self = this;
        const name =
            this.mapName.indexOf('/') >= 0
                ? this.mapName + '.json'
                : this.mapName + '/' + this.mapName + '.json';
        fetchJson('./shared/maps/' + name).then(
            (data) => self._useMapData(data),
            function (err) {
                if (tries >= RETRY_WAITS_MS.length) {
                    self._loadFailed(err);
                    return;
                }
                console.warn('Map ' + name + ' did not load (' + err + '): trying again.');
                setTimeout(function () {
                    if (self._isWanted()) self._loadMapJsonLocal(tries + 1);
                }, RETRY_WAITS_MS[tries]);
            }
        );
    }

    _useMapData(data) {
        try {
            this.loadMapData(data);
        } catch (err) {
            // (an error in what comes after the map has been read isn't the map's)
            if (this.mapLoaded) console.error('After map ' + this.mapName + ' was loaded: ' + err);
            else this._loadFailed(err);
        }
    }

    // Whether the player is still going to this map: the server may have refused.
    _isWanted() {
        return this.game.currentMap === this;
    }

    // The player stays frozen until their map is there, so without it there is nothing
    // to do but start again.
    _loadFailed(err) {
        console.error('Failed to load map ' + this.mapName + ': ' + err);
        if (!this._isWanted()) return;
        this.game.clienterror_callback(
            'The map could not be loaded. Check your internet connection, then press REFRESH.'
        );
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
        // Used by mapcamera.js.
        this.tilesize = map.tilesize;
        // split map sections: where this file's top-left tile sits in the full map (0 for whole maps);
        // the HUD adds it to the player's tile position
        this.worldX = map.worldX || 0;
        this.worldY = map.worldY || 0;
    }

    // Doors, checkpoints, camera areas and high/animated tiles (mapobjects.js).
    _initMapObjects(map) {
        this.high = {};
        for (let h of map.high) {
            this.high[h] = true;
        }

        this.animated = map.animated;
        this.doors = readDoors(map, this.mapIndex);
        this.checkpoints = this._getCheckpoints(map);
        this.camera = this._getCameraArea(map);

        // A new GameMap is only made for a new map: a teleport on the same map keeps this one
        // (gamemovement.js's teleportMaps()).
        this.currentCameraArea = null;
        // Paired with currentCameraArea above - getCurrentCameraArea()
        // (mapobjects.js) uses this to tell a freshly-entered cameraArea apart
        // from one the player was already standing in, so it must not carry Area
        // references from the previous map's (rebuilt) `this.camera` array into
        // this one.
        this._prevCameraAreas = [];
    }

    _loadTilesets() {
        this.tilesets = game.renderer.tilesets;
        this.tilesetsLoaded = true;
    }

    _generateCollisionGrid() {
        this.grid = new Array(this.height);
        for (let i = 0; i < this.height; ++i) {
            this.grid[i] = new Uint8Array(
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

    getCollision(gx, gy) {
        if (this.isOutOfBounds(gx, gy)) return 0;

        return this.grid[gy][gx];
    }
}

mixin(GameMap, MapQueries);
installMapObjects(GameMap.prototype);
installMapCamera(GameMap.prototype);
