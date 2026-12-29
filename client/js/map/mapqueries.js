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

// Grid, collision and bounds queries on the map's own tile and collision data. Added to
// Map.prototype by map.js.
import { G_TILESIZE } from '../constants.js';
import Utils from '../utils.js';

const HARVEST_TILE_TYPES = {
    axe: [678, 679, 698, 699, 855, 875, 274, 275, 294, 295]
};

export function installMapQueries(proto) {
    proto.isCollidingPoint = function (x, y) {
        const gx = Math.floor(x / G_TILESIZE),
            gy = Math.floor(y / G_TILESIZE);

        return this.isOutOfBounds(gx, gy) || this.isCollidingGrid(gx, gy);
    };

    // Runs for every pixel a character moves, so it makes no arrays and reads each grid row once. d
    // > 0, so x1 <= x2 and y1 <= y2.
    proto.isColliding = function (x, y) {
        const gx = x / G_TILESIZE,
            gy = y / G_TILESIZE,
            d = 0.49, // A little less than 0.5.
            // Math.floor, not ~~, which rounds towards zero: one tile past the left/top edge would
            // count as tile 0.
            x1 = Math.floor(gx - d),
            y1 = Math.floor(gy - d),
            x2 = Math.floor(gx + d),
            y2 = Math.floor(gy + d);

        // A map whose data hasn't loaded yet (the next map during a teleport, e.g. crossing a map
        // section's edge with mobs moving next to you) has no grid yet: everything is blocked.
        if (!this.tileDataLoaded) return true;
        if (x1 < 0 || y1 < 0 || x2 >= this.width || y2 >= this.height)
            return true;

        const grid = this.collision,
            row1 = grid[y1],
            row2 = grid[y2];

        return (
            row1[x1] === 1 || row1[x2] === 1 || row2[x1] === 1 || row2[x2] === 1
        );
    };

    proto.isCollidingGrid = function (gx, gy) {
        return this.isCollidingCell(gx, gy);
    };

    /**
     * Returns true if the given position is located within the dimensions of the map.
     *
     * @returns {Boolean} Whether the position is out of bounds.
     */
    proto.isOutOfBounds = function (x, y) {
        return (
            !Utils.isInt(x) ||
            !Utils.isInt(y) ||
            x < 0 ||
            x >= this.width ||
            y < 0 ||
            y >= this.height
        );
    };

    // The weapon type a tile is harvested with ('axe', ...), or null when it
    // isn't a harvest tile.
    proto.getHarvestTileType = function (pos) {
        for (const type in HARVEST_TILE_TYPES) {
            if (this.isHarvestTile(pos, type)) return type;
        }
        return null;
    };

    proto.isHarvestTile = function (pos, type) {
        const tiles = this.getTiles(pos.gx, pos.gy);
        if (!tiles || tiles.length === 0) return false;

        const types = HARVEST_TILE_TYPES;
        if (!types.hasOwnProperty(type)) return false;

        let res = false;
        if (Array.isArray(tiles)) {
            res = types[type].some(function (tile) {
                return tiles.includes(tile);
            });
        } else {
            res = types[type].includes(tiles);
        }
        return res;
    };

    proto.getTiles = function (gx, gy) {
        if (this.isOutOfBounds(gx,gy))
            return 0;

        return this.tile[gy][gx];
    };

    proto.getCollision = function (gx, gy) {
        if (this.isOutOfBounds(gx,gy))
            return 0;

        return this.collision[gy][gx];
    };
}
