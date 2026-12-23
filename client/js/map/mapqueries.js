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

// Mixin extracted from mapcontainer.js (formerly mapcontainer/mapcontainerqueries.js;
// mapcontainer.js has itself since been renamed map/mapcamera.js, and later merged onto
// this same Map.prototype too - see its own header comment), then moved to be Map's own
// behavior: grid/collision/bounds queries -
// isCollidingPoint/isColliding/isCollidingGrid, isOutOfBounds/isOutOfCameraBounds,
// isHarvestTile, getTiles/getCollision.
// Applied onto Map.prototype via install*(...) call in map.js; not a standalone class.
// Operates directly on `this` (already the Map instance, with its own width/height/
// tile/collision grids) instead of reaching up into a parent container for them -
// this used to be installed on MapContainer.prototype (MapCamera's former name), back
// when it fetched the child Map via `this.getMap(0)` on nearly every call. Now that
// MapCamera is itself merged onto this same prototype (see map/mapcamera.js), its own
// methods reach these directly too, with no wrapper/indirection needed - and neither do
// this API's many external callers (game.currentMap.isColliding(x,y) and the like),
// since `currentMap` already IS a Map instance. GridPositionToTileIndex isn't included
// here - Map already has an identical native method of its own (see map.js).
import { G_TILESIZE } from '../constants.js';
import Utils from '../utils.js';

// FIX (perf): was rebuilt (new object + new array literal) on every single
// isHarvestTile() call below, which runs on every hover/cursor-position check.
// The tile-kind data is static, so build it once at module load instead.
const HARVEST_TILE_TYPES = {
    axe: [678, 679, 698, 699, 855, 875, 274, 275, 294, 295]
};

export function installMapQueries(proto) {
    proto.isCollidingPoint = function (x, y) {
        const gx = Math.floor(x / G_TILESIZE),
            gy = Math.floor(y / G_TILESIZE);

        return this.isOutOfBounds(gx, gy) || this.isCollidingGrid(gx, gy);
    };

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
    proto.isColliding = function (x, y) {
        const gx = x / G_TILESIZE,
            gy = y / G_TILESIZE,
            d = 0.49, // A little less than 0.5.
            // FIX (off-by-one at the near/top-left map edge): `~~` truncates toward
            // zero, not down - for a character centered in the map's edge tile
            // (e.g. x=8, gx=0.5), taking one more full grid step past the true edge
            // (x=-8, gx=-0.5, i.e. the nonexistent "tile -1") gives
            // `~~(gx-d)=~~(-0.99)=0` (still non-negative!), so the `x1 < 0` bounds
            // check below never caught it - the player could walk one full tile
            // past the left/top edge into space _updateGrid()'s tile-sampling
            // window (mapcamera.js) never renders (it's clamped to a minimum of
            // world tile 0), matching the "off by one at (0,0), can walk off the
            // rendered map" report. Math.floor rounds down for negative values too
            // (Math.floor(-0.99) = -1), so that illegal step is correctly caught,
            // while the legitimate edge-tile position (gx=0.5) is unaffected. The
            // far/bottom-right edge never had this bug - `x2 >= this.width` below
            // already works correctly for positive overshoot, where truncating
            // toward zero and rounding down agree.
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

    /**
     * Returns true if the given position is located within the dimensions of the map.
     *
     * @returns {Boolean} Whether the position is out of bounds.
     */
    proto.isOutOfCameraBounds = function (x, y) {
        const ts = G_TILESIZE,
            to = G_TILESIZE >> 1;
        // FIX: called bare `isInt(...)` (no such global) instead of `Utils.isInt(...)`
        // (see isOutOfBounds() just above for the correct form); would throw
        // ReferenceError the moment this method is called.
        return (
            !Utils.isInt(x) ||
            !Utils.isInt(y) ||
            x < to ||
            x >= this.width * ts - to ||
            y < to ||
            y >= this.height * ts - to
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
