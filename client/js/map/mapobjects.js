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

// Doors, checkpoints, camera areas, and high and animated tiles: reading them from the map's data
// (doors: shared/js/map/mapdoors.js) and looking them up. Added to Map.prototype by map.js.
import MapArea from '../../shared/js/map/maparea.js';
import { G_TILESIZE } from '../constants.js';

export function installMapObjects(proto) {
    /**
     * Returns true if the given tile id is "high", i.e. above all entities.
     * Used by the renderer to know which tiles to draw after all the entities
     * have been drawn.
     *
     * @param {Number} id The tile id in the tileset
     * @see Renderer.drawHighTiles
     */
    proto.isHighTile = function (id) {
        return this.high[id];
    };

    proto.getDoor = function (entity) {
        return this.doors.find(function (door) {
            return door.contains(entity);
        });
    };

    proto._getCheckpoints = function (map) {
        const checkpoints = [];
        Object.values(map.checkpoints || {}).forEach(function (cp) {
            const area = new MapArea(cp.x, cp.y, cp.w, cp.h);
            area.id = cp.id;
            checkpoints.push(area);
        });
        return checkpoints;
    };

    proto._getCameraArea = function (map) {
        const areas = [];
        Object.values(map.camera || {}).forEach(function (ca) {
            const area = new MapArea(ca.x, ca.y, ca.w, ca.h);
            area.id = ca.id;
            areas.push(area);
        });
        return areas;
    };

    // Where two cameraAreas overlap (or share an edge tile), the one the player has just walked
    // into takes over. "Just" matters: only an area that didn't contain them at the last check
    // counts (this._prevCameraAreas). Otherwise the view would switch back and forth on every check
    // while they're in both.
    proto.getCurrentCameraArea = function (entity) {
        if (!entity) {
            this._prevCameraAreas = [];
            return undefined;
        }

        const current = this.currentCameraArea;
        const prevContaining = this._prevCameraAreas || [];

        const containing = [];
        let currentStillContains = false;
        let freshlyEntered;

        for (let i = 0; i < this.camera.length; ++i) {
            const area = this.camera[i];
            if (!area.contains(entity)) continue;

            containing.push(area);

            if (area === current) {
                currentStillContains = true;
            } else if (!freshlyEntered && prevContaining.indexOf(area) === -1) {
                freshlyEntered = area;
            }
        }

        this._prevCameraAreas = containing;

        if (freshlyEntered) return freshlyEntered;
        if (currentStillContains) return current;
        if (containing.length) return containing[0];

        return undefined;
    };

    // Converts a cameraArea's pixel-space Area (x/y/width/height, straight
    // from the Tiled map data - see _getCameraArea() above) into inclusive
    // tile-grid column/row bounds, in the same (l, k)/(gx, gy) coordinate
    // space MapCamera's tileGrid/collisionGrid and getTiles()/
    // getCollision() use. Used by _updateGrid() (mapcamera.js) to
    // restrict tile loading and camera scrolling to the area's own footprint
    // while the player is standing inside it.
    proto.getCameraAreaGridBounds = function (area) {
        const ts = G_TILESIZE;
        return {
            gx0: Math.floor(area.x / ts),
            gy0: Math.floor(area.y / ts),
            gx1: Math.ceil((area.x + area.width) / ts) - 1,
            gy1: Math.ceil((area.y + area.height) / ts) - 1
        };
    };
}
