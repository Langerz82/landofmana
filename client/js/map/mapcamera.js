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

// The part of the map that is on screen: the tile window, how far it scrolls, and the camera
// bounds. Added to Map.prototype by map.js.
// This loads nothing itself: map.js's loadMapData() calls _finishCameraLoading() once map<N>.json
// has been read.
// There are two signals:
// - ready(): map<N>.json has been read. gamemovement.js's teleportMaps() then sends the teleport
//   request.
// - allReady(): the tile window has been built too (reloadMaps(), called by game.js's initGrid()
//   once the server has confirmed the teleport). See clientcallbacksmap.js.
import { game } from '../context.js';
import { G_TILESIZE } from '../constants.js';
import Utils from '../utils.js';

export function installMapCamera(proto) {
    proto._initCamera = function () {
        // Whether the render-grid setup below (_updateScrollBounds()/
        // _initGrids()) has run - set at the end of _finishCameraLoading(),
        // once map.js's real map<N>.json data has actually parsed (see this
        // file's own header comment - there's no separate "camera" load step
        // left to gate this on). Read externally by gameentityqueries.js's
        // getEntityAt() and gameclient.js's onSpawn().
        this.mapLoaded = false;
        // Whether the render grid (collisionGrid/tileGrid below) has actually
        // been filled with real per-tile data via moveGrid()/_updateGrid() - as
        // opposed to just allocated (mapLoaded above). Read externally by
        // gamecursor.js, gamemovement.js's findPath(), renderer.js, and
        // gameentityqueries.js's forEachVisibleTile().
        this.gridReady = false;
        this.collisionGrid = [];
        this.tileGrid = [];
        this.itemGrid = [];
    };

    // Called from map.js's loadMapData() once map<N>.json has been read.
    proto._finishCameraLoading = function () {
        this._updateScrollBounds();
        this._initGrids();
        this.mapLoaded = true;

        this._isReady();
    };

    // Fires the early ready() signal (gamemovement.js's teleportMaps() uses it to
    // know when it's safe to send the server the teleport request) - distinct
    // from map.js's own _isDataReady()/isLoaded, which fires right alongside this
    // (both are now called from the same loadMapData() completion - see this
    // file's header comment), and from allReady() below, which fires later still,
    // once the render grid has actually been built.
    proto._isReady = function () {
        if (this.ready_func) {
            this.ready_func();
        }
    };

    proto.ready = function (f) {
        this.ready_func = f;
    };

    proto._initGrids = function () {
        const c = game.camera;
        for (let i = 0; i < c.gridHE; ++i) {
            this.collisionGrid[i] = [];
            this.itemGrid[i] = [];
            this.tileGrid[i] = [];
            for (let j = 0; j < c.gridWE; ++j) {
                this.collisionGrid[i][j] = false;
                this.tileGrid[i][j] = 0;
                this.itemGrid[i][j] = {};
            }
        }
    };

    // The map's size in pixels. Undefined until its tile data has loaded.
    Object.defineProperty(proto, 'widthX', {
        configurable: true,
        get: function () {
            return this.tileDataLoaded
                ? (this.width - 1) * this.game.tilesize
                : undefined;
        }
    });

    Object.defineProperty(proto, 'heightY', {
        configurable: true,
        get: function () {
            return this.tileDataLoaded
                ? (this.height - 1) * this.game.tilesize
                : undefined;
        }
    });

    // How far the view can scroll: the whole map, or the active cameraArea's room
    // (this.currentCameraArea, which _updateGrid() sets before calling this). camera.js and
    // _updateGrid() both use these bounds, so the entities and the tiles stop at the same world
    // pixel. Run again by camera.rescale(), which changes the grid sizes.
    // oxMax/oyMax is the furthest tile the tile window can start at. Entities are drawn at `x -
    // camera.x` and tile column j of the window at `j*ts - sox + offX` (offX is normally -wOffX),
    // so the two only line up if, where the camera stops,
    //   camera.x == ox*ts + wOffX
    // which is how gcex/gcey follow from oxMax/oyMax.
    // oxMax isn't simply `width - gridWE`: wOffX can be nearly two tiles, and the window's last
    // column is then beyond the edge of the screen. So find the last column that is really on
    // screen (lx/ly), and put the map's last column there. The near edge has no such problem,
    // because offX goes to 0 there (rendererscaling.js's setTilesOffset()).
    proto._updateScrollBounds = function () {
        const c = game.camera;
        const ts = G_TILESIZE;

        // width/height/currentCameraArea now come from this same object's own
        // map.js fields. No map data parsed yet (tileDataLoaded, map.js) -
        // nothing to compute bounds against yet. Replaces the old
        // `!mapForBounds || !mapForBounds.mapLoaded` guard, back when this
        // reached into a separate child Map for that state.
        if (!this.tileDataLoaded) return;

        const area = this.currentCameraArea;
        let gx0, gy0, gx1, gy1;
        if (area) {
            const b = this.getCameraAreaGridBounds(area);
            gx0 = b.gx0;
            gy0 = b.gy0;
            gx1 = b.gx1;
            gy1 = b.gy1;
        } else {
            gx0 = 0;
            gy0 = 0;
            gx1 = this.width - 1;
            gy1 = this.height - 1;
        }

        // The current scroll range, in tile-grid columns/rows - either the
        // whole map (no active cameraArea) or the area's own footprint.
        // _updateGrid() reuses these directly for its gx/gy clamp and its
        // "which cells to blank" check.
        this.scrollGx0 = gx0;
        this.scrollGy0 = gy0;
        this.scrollGx1 = gx1;
        this.scrollGy1 = gy1;

        // The last local column/row where an entity is still fully on screen. isColliding()
        // (shared/js/map/mapqueries.js) lets an entity's centre get to within d tiles of the edge of the map, so
        // up to (1 - d) tiles past the start of the last tile, and that much must fit on the
        // screen. d has to be the same there and here.
        const d = 0.49;
        const marginPx = ts * (1 - d);

        const lx = Math.floor((c.screenX + c.wOffX - marginPx) / ts);
        const ly = Math.floor((c.screenY + c.wOffY - marginPx) / ts);

        // gx1/gy1 (the last in-range column/row - either the map's or the
        // active area's) stands in for the old hardcoded `this.width - 1` /
        // `this.height - 1`; identical to those when no area is active.
        this.oxMax = gx1 - lx;
        this.oyMax = gy1 - ly;

        // The near bound: 0, or the active cameraArea's left/top edge.
        this.gcsx = gx0 * ts;
        this.gcsy = gy0 * ts;

        this.gcex = this.oxMax * ts + c.wOffX;
        this.gcey = this.oyMax * ts + c.wOffY;
    };

    proto.allReady = function (f) {
        this.all_ready_func = f;
    };

    // Sets up allReady(). Called by game.js's initGrid() once the server has confirmed the
    // teleport; the constructor in map.js has already started loading the map.
    proto.reloadMaps = function (init) {
        if (init) this._armAllReady();
    };

    // If the map data has already loaded, run onDataReady ourselves: _onDataReady() callbacks are
    // only called once, at the end of loadMapData(). That is always so on a same-map teleport,
    // which reuses this object (teleportMaps() in gamemovement.js), and often on a new map. Without
    // it the player would stay frozen.
    // Through a promise, so that it still comes after clientcallbacksmap.js has called allReady()
    // for this teleport.
    proto._armAllReady = function () {
        const self = this;

        const onDataReady = function () {
            self.gridUpdated = true;
            if (self.all_ready_func) {
                self.all_ready_func();
            }
            self.gridReady = true;
            self.moveGrid(true);
            game.renderer.forceRedraw = true;
        };

        if (this.isLoaded) {
            Promise.resolve().then(onDataReady);
        } else {
            this._onDataReady(onDataReady);
        }
    };

    proto.moveGrid = function () {
        const fe = game.camera.focusEntity;

        // Guards against _updateGrid() running before _initGrids() (above) has
        // allocated this.collisionGrid[i]/this.tileGrid[i] as arrays - protects
        // external callers (camera.js, renderer.js) that can call moveGrid() at
        // any time, independent of this map's own load state, not just this
        // file's own internal call from _armAllReady()'s onDataReady above
        // (which only ever runs once mapLoaded is already guaranteed true - see
        // _finishCameraLoading()'s own comment).
        if (!fe || !this.gridReady || !this.mapLoaded) return false;

        this._updateGrid();

        return true;
    };

    proto._updateGrid = function () {
        const c = game.camera;
        const fe = c.focusEntity;

        const cgw = c.gridWE;
        const cgh = c.gridHE;
        const cgwh = cgw >> 1;
        const cghh = cgh >> 1;

        let gx = fe.x >> 4,
            gy = fe.y >> 4;

        // Refresh which cameraArea (if any) the player is currently standing
        // in, then recompute oxMax/oyMax/gcsx/gcex/gcsy/gcey to match (see
        // _updateScrollBounds()'s own comment) BEFORE using them below - this
        // is what keeps this tile window and camera.js's pixel-precise
        // entity camera (which reads those same gcsx/gcex/gcsy/gcey in
        // setRealCoords()) frozen at the exact same world pixel at a
        // cameraArea's edge, instead of drifting apart.
        // currentCameraArea/getCurrentCameraArea live on this same object
        // (map/mapobjects.js) - this method only ever runs from moveGrid(),
        // gated on `this.gridReady`, which is only ever set once this object's
        // own data has finished loading (see moveGrid()'s own comment), so
        // this.width/this.height/etc. below are guaranteed populated.
        this.currentCameraArea = this.getCurrentCameraArea(fe) || null;
        this._updateScrollBounds();

        const cols = this.scrollGx1 - this.scrollGx0 + 1;
        const rows = this.scrollGy1 - this.scrollGy0 + 1;

        // Centre an axis that doesn't fill the screen: there the clamp's maximum is below its
        // minimum, which would pin the map to one edge. For the upper bound, see
        // _updateScrollBounds().
        gx =
            cols < cgw
                ? this.scrollGx0 + ~~((cols - cgw) / 2)
                : Utils.clamp(this.scrollGx0, this.oxMax, gx - cgwh);
        gy =
            rows < cgh
                ? this.scrollGy0 + ~~((rows - cgh) / 2)
                : Utils.clamp(this.scrollGy0, this.oyMax, gy - cghh);

        // The terrain has to match the entities, which are drawn against camera.x/y, so take the
        // tile window from the camera rather than from the gx/gy above, which can differ by a tile
        // in rooms close to the screen size. The renderer draws window row i at screen i*TS - soy +
        // offY (rendererscaling.js's setGridOffset()/setTilesOffset()) and world row y at y -
        // camera.y, so the window starts at camera.y - soy + offY. Refresh the camera first: its
        // bounds may just have changed above, e.g. on entering another room. Rounded to the nearest
        // tile: odd window sizes leave the renderer a pixel or so off.
        c.setRealCoords();
        const tileOrigin = function (camPos, scrolling, canScroll, feSub, wOff, r, s) {
            const sub = scrolling ? feSub : 0;
            let off = -wOff;
            if (canScroll && r < s) off = Math.min(off + Math.abs(r - s), 0);
            return Math.round((camPos - sub + off) / G_TILESIZE);
        };
        // (When camera.js centres a range smaller than the screen this gives back exactly the centred
        // window above; the gx/gy above are kept only as the fallback reasoning for that case.)
        gx = tileOrigin(c.x, c.scrollX, c.canScrollX, fe.x % G_TILESIZE, c.wOffX, c.rx, c.sx);
        gy = tileOrigin(c.y, c.scrollY, c.canScrollY, fe.y % G_TILESIZE, c.wOffY, c.ry, c.sy);

        const ox = gx;
        const oy = gy;

        for (let i = 0, k = oy, l = ox; i < cgh; ++i, ++k) {
            l = ox;
            for (let j = 0; j < cgw; ++j, ++l) {
                // Outside the active scroll range (the whole map when no
                // cameraArea is active, in which case this is always false -
                // getTiles()/getCollision() already return 0 for any l/k out
                // of the map's own bounds; an active cameraArea's own
                // footprint otherwise) - leave the cell blank instead of
                // loading the map's tile there.
                if (
                    l < this.scrollGx0 ||
                    l > this.scrollGx1 ||
                    k < this.scrollGy0 ||
                    k > this.scrollGy1
                ) {
                    this.collisionGrid[i][j] = false;
                    this.tileGrid[i][j] = 0;
                    continue;
                }
                this.collisionGrid[i][j] = this.getCollision(l, k);
                this.tileGrid[i][j] = this.getTiles(l, k);
            }
        }
    };
}
