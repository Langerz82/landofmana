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

import Pathfinder from './pathfinder.js';
import { G_TILESIZE, G_DEBUG } from '../core/constants.js';
import Utils from '../../shared/server/serverutils.js';

// How many extra tiles around the two ends A* looks in: the first grid, and the
// next one only if there is no path in that.
const GRID_MARGINS = [3, 12];

// Finding paths on a map. The pathfinder and its grids are fields of the
// MapEntities (`this.me`), as callbacks and entities use them directly
// (map.entities.pathfinder, map.entities.entitygrid).
class MapPathfindingService {
    constructor(mapEntities) {
        this.me = mapEntities;
    }

    initPathFinder() {
        this.me.pathfinder = new Pathfinder(
            this.me.map.width,
            this.me.map.height
        );
    }

    initPathingGrid() {
        const map = this.me.map;
        console.debug(
            'pathinggrid height:' + map.height + ', width:' + map.width
        );

        const grid = new Array(map.height);
        for (let i = 0; i < map.height; ++i) {
            grid[i] = new Uint8Array(map.width);
            for (let j = 0; j < map.width; ++j) {
                if (map.grid[i][j]) grid[i][j] = 1;
                else grid[i][j] = 0;
            }
        }
        this.me.entitygrid = grid.slice(0);

        console.debug(
            'Initialized the pathing grid with static colliding cells.'
        );
    }

    // Makes `path` (pixel waypoints) start exactly at (x, y): (x, y), then the corner
    // that keeps every leg on one axis, then the old first waypoint, then the rest;
    // repeated and collinear waypoints are merged (dropUneededNodes).
    startAtPosition(path, x, y) {
        if (!path || path.length === 0) return path;
        const first = path[0];
        if (first[0] === x && first[1] === y) return path;
        const out = [[x, y]];
        if (first[0] !== x && first[1] !== y) {
            // one leg on each axis: go along the axis the next leg doesn't use first,
            // so the turn onto the path's own line happens on the tile centre
            const next = path[1];
            const nextAlongX = next && next[1] === first[1];
            out.push(nextAlongX ? [x, first[1]] : [first[0], y]);
        }
        for (const node of path) out.push([node[0], node[1]]);
        return this.me.pathfinder.dropUneededNodes(out);
    }

    // maxGrids: how many of the GRID_MARGINS to look in before giving up.
    findPath(character, x, y, ignoreList, maxGrids = GRID_MARGINS.length) {
        const pathfinder = this.me.pathfinder;
        const map = this.me.map;

        if (pathfinder && character) {
            const grid = map.grid;
            let path = null;
            const pS = [character.x, character.y];
            const ts = G_TILESIZE;

            if (map.isColliding(character.x, character.y)) {
                return null;
            }

            const pE = [x, y];
            if (map.isColliding(x, y)) {
                return null;
            }

            if (pS[0] === pE[0] && pS[1] === pE[1]) {
                if (G_DEBUG) console.info(Utils.captureStack());
                return null;
            }

            const fgpS = [~~(pS[0] / ts), ~~(pS[1] / ts)];
            const fgpE = [~~(pE[0] / ts), ~~(pE[1] / ts)];
            // Exact (decimal) grid positions for A*, which handles sub-tile
            // start/end points itself. findDirectPath() below works on the
            // tiles they are in, fgpS/fgpE.
            const gpS = [pS[0] / ts, pS[1] / ts];
            const gpE = [pE[0] / ts, pE[1] / ts];

            // Most paths are a straight line or a single turn. That is checked on
            // the map's own grid, so nothing is copied unless A* is needed.
            if (G_DEBUG) {
                console.info('findDirectPath - fgpS:' + JSON.stringify(fgpS));
                console.info('findDirectPath - fgpE:' + JSON.stringify(fgpE));
            }
            let subpath = pathfinder.findDirectPath(grid, fgpS, fgpE);

            if (subpath) {
                subpath = pathfinder.makeNodesMidPoints(subpath);
                subpath = pathfinder.dropUneededNodes(subpath);
                if (G_DEBUG)
                    console.info(
                        'findDirectPath - subpath:' + JSON.stringify(subpath)
                    );
                let res = pathfinder.getFullFromShortPath(subpath, 0, 0);
                res = this.startAtPosition(res, character.x, character.y);
                if (G_DEBUG)
                    console.info('findDirectPath - res:' + JSON.stringify(res));
                if (!pathfinder.isValidGridPath(grid, res, true)) {
                    console.error(Utils.captureStack());
                    return null;
                }
                return res;
            }

            for (const margin of GRID_MARGINS.slice(0, maxGrids)) {
                const { crop, minX, minY } = pathfinder.getShortGrid(
                    grid,
                    fgpS,
                    fgpE,
                    margin
                );
                path = pathfinder.findShortPath(
                    crop,
                    minX,
                    minY,
                    [gpS[0] - minX, gpS[1] - minY],
                    [gpE[0] - minX, gpE[1] - minY]
                );
                if (path) {
                    path = pathfinder.dropUneededNodes(path);
                    path = pathfinder.getFullFromShortPath(path, minX, minY);
                }
                if (G_DEBUG)
                    console.info(
                        'findPath - within ' +
                            margin +
                            ' tiles:' +
                            JSON.stringify(path)
                    );
                if (path) break;
            }

            if (!path) {
                // Often there simply is none: the place can't be walked to.
                console.debug(
                    'findPath - no path to ' +
                        x +
                        ', ' +
                        y +
                        ' for ' +
                        character.id
                );
                return null;
            }
            if (!pathfinder.isValidGridPath(map.grid, path, true)) {
                console.error(Utils.captureStack());
                return null;
            }
            if (!(path[0][0] === character.x && path[0][1] === character.y)) {
                console.error(Utils.captureStack());
                return null;
            }
            return path;
        }
        return null;
    }
}

export default MapPathfindingService;
