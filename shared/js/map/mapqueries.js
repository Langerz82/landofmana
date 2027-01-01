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

// Questions about a map's tiles: what blocks the way, and what can be harvested.
// Mixed into GameMap on the gameserver and in the web client (js/map/map.js of
// each), which load `tile` and `grid` (the collisions, 1 where nothing can walk),
// both [gy][gx].
import { G_TILESIZE } from '../constants.js';
import { IS_SERVER } from '../serverflag.js';

const HARVEST_TILE_TYPES = {
    axe: [678, 679, 698, 699, 855, 875, 274, 275, 294, 295]
};

export default class MapQueries {
    // The client can ask about a map whose data hasn't loaded yet (the next map
    // during a teleport, e.g. crossing a map section's edge with mobs moving next
    // to you). It has no grid: everything is blocked.
    _hasNoGridYet() {
        return !IS_SERVER && !this.tileDataLoaded;
    }

    isCollidingPoint(x, y) {
        const gx = Math.floor(x / G_TILESIZE),
            gy = Math.floor(y / G_TILESIZE);

        return this.isOutOfBounds(gx, gy) || this.isCollidingGrid(gx, gy);
    }

    // Runs for every pixel a character moves, so it makes no arrays and reads each grid row once. d
    // > 0, so x1 <= x2 and y1 <= y2.
    isColliding(x, y) {
        const gx = x / G_TILESIZE,
            gy = y / G_TILESIZE,
            d = 0.49, // A little less than 0.5.
            // Math.floor, not ~~, which rounds towards zero: one tile past the left/top edge would
            // count as tile 0.
            x1 = Math.floor(gx - d),
            y1 = Math.floor(gy - d),
            x2 = Math.floor(gx + d),
            y2 = Math.floor(gy + d);

        if (this._hasNoGridYet()) return true;
        if (x1 < 0 || y1 < 0 || x2 >= this.width || y2 >= this.height)
            return true;

        const grid = this.grid,
            row1 = grid[y1],
            row2 = grid[y2];

        return (
            row1[x1] === 1 || row1[x2] === 1 || row2[x1] === 1 || row2[x2] === 1
        );
    }

    isCollidingGrid(gx, gy) {
        if (this._hasNoGridYet()) return true;
        const row = this.grid[gy];
        return !row || row[gx] === 1;
    }

    // Whether an arrow can fly from one place to another: no tile on the straight line
    // between theirs is solid, nor are both of those beside it where it passes between
    // two corners. The same in both directions, or only one of two archers could hit the
    // other.
    hasClearShot(x1, y1, x2, y2) {
        let gx = Math.floor(x1 / G_TILESIZE),
            gy = Math.floor(y1 / G_TILESIZE),
            endX = Math.floor(x2 / G_TILESIZE),
            endY = Math.floor(y2 / G_TILESIZE);
        if (gx > endX || (gx === endX && gy > endY)) [gx, gy, endX, endY] = [endX, endY, gx, gy];

        const dx = endX - gx,
            dy = Math.abs(endY - gy),
            stepY = gy < endY ? 1 : -1;
        let error = dx - dy;
        while (gx !== endX || gy !== endY) {
            const across = 2 * error > -dy,
                along = 2 * error < dx;
            if (
                across &&
                along &&
                this.isCollidingGrid(gx + 1, gy) &&
                this.isCollidingGrid(gx, gy + stepY)
            )
                return false;
            if (across) {
                error -= dy;
                gx++;
            }
            if (along) {
                error += dx;
                gy += stepY;
            }
            if ((gx !== endX || gy !== endY) && this.isCollidingGrid(gx, gy)) return false;
        }
        return true;
    }

    /**
     * Returns true if the given position is located within the dimensions of the map.
     *
     * @returns {Boolean} Whether the position is out of bounds.
     */
    isOutOfBounds(x, y) {
        const isValid = IS_SERVER
            ? typeof x === 'number' && typeof y === 'number'
            : x % 1 === 0 && y % 1 === 0;
        return (
            !isValid ||
            x < 0 ||
            x >= this.width ||
            y < 0 ||
            y >= this.height
        );
    }

    // The weapon type the tile at grid position `pos` is harvested with ('axe',
    // ...), or null when it isn't a harvest tile.
    getHarvestTileType(pos) {
        for (const type in HARVEST_TILE_TYPES) {
            if (this.isHarvestTile(pos, type)) return type;
        }
        return null;
    }

    isHarvestTile(pos, type) {
        const tiles = this.getTiles(pos.gx, pos.gy);
        if (!tiles || tiles.length === 0) return false;

        if (!Object.hasOwn(HARVEST_TILE_TYPES, type)) return false;

        // One tile id, or a list of them where tiles are layered. The server's
        // lists are Uint32Arrays, for which Array.isArray() is false.
        if (typeof tiles === 'number')
            return HARVEST_TILE_TYPES[type].includes(tiles);
        return HARVEST_TILE_TYPES[type].some((tile) => tiles.includes(tile));
    }

    getTiles(gx, gy) {
        if (this.isOutOfBounds(gx, gy)) return 0;

        return this.tile[gy][gx];
    }
}
