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

import Utils from '../core/utils.js';
import { G_TILESIZE } from '../core/constants.js';

// Split out of map/mapentities.js -- the bucket-grid mechanics behind every
// proximity query in the game (see the G_SPATIAL_SIZE comment in
// constants.js for how the cell size was chosen). This piece only ever
// touches its own grid/cell-size and the map's dimensions -- it has no
// dependency on MapEntities' entity registry (the players/mobs/items/...
// Maps), so unlike mapbroadcaster.js/pathfindingservice.js it doesn't need
// a back-reference to the owning MapEntities at all. Nothing outside
// mapentities.js reaches this class directly (confirmed: no external
// `entities.spatial`/`entities.spatialSize` access anywhere in the
// codebase) -- MapEntities keeps its existing getSpatialEntities/
// addSpatial/removeSpatial/updateSpatial method names as one-line
// delegates, so no external call site changes.
class SpatialIndex {
    constructor(map, size) {
        this.map = map;
        this.spatialSize = size;
        this.spatial = [];
        const spatialWidth = Math.ceil(map.width / size);
        const spatialHeight = Math.ceil(map.height / size);
        for (let i = 0, j = 0; i < spatialHeight; i++) {
            this.spatial[i] = [];
            for (j = 0; j < spatialWidth; j++) {
                this.spatial[i][j] = [];
            }
        }
    }

    getSpatialEntities(arr) {
        const x1 = ~~(Math.max(arr[0], 0) / this.spatialSize);
        const y1 = ~~(Math.max(arr[1], 0) / this.spatialSize);
        const x2 = ~~(Math.min(arr[2], this.map.width - 1) / this.spatialSize);
        const y2 = ~~(Math.min(arr[3], this.map.height - 1) / this.spatialSize);

        const res = [];
        for (let j = y1; j <= y2; ++j) {
            for (let i = x1; i <= x2; ++i) {
                for (const entity of this.spatial[j][i]) {
                    if (!entity) continue;
                    res.push(entity);
                }
            }
        }
        return res;
    }

    add(entity) {
        if (!entity || entity.x == null || entity.y == null) return;

        const ts = G_TILESIZE;
        const gx = ~~(entity.x / ts);
        const gy = ~~(entity.y / ts);

        const spx = ~~(gx / this.spatialSize);
        const spy = ~~(gy / this.spatialSize);

        // bounds check
        if (
            spy < 0 ||
            spy >= this.spatial.length ||
            spx < 0 ||
            spx >= this.spatial[spy].length
        ) {
            return;
        }

        entity.spx = spx;
        entity.spy = spy;
        entity.spatialMap = true;

        this.spatial[spy][spx].push(entity);
    }

    remove(entity) {
        if (entity.spatialMap) {
            const spx = entity.spx;
            const spy = entity.spy;

            // bounds check
            if (
                spy < 0 ||
                spy >= this.spatial.length ||
                spx < 0 ||
                spx >= this.spatial[spy].length
            ) {
                return;
            }

            const spatial = this.spatial[spy][spx];
            Utils.removeFromArray(spatial, entity);
            entity.spatialMap = false;
        }
    }

    update(entity) {
        if (!entity || entity.x == null || entity.y == null) return;

        const ts = G_TILESIZE;
        const gx = ~~(entity.x / ts);
        const gy = ~~(entity.y / ts);

        const spx = ~~(gx / this.spatialSize);
        const spy = ~~(gy / this.spatialSize);

        if (entity.spatialMap && entity.spx === spx && entity.spy === spy)
            return;

        this.remove(entity);
        this.add(entity);
    }
}

export default SpatialIndex;
