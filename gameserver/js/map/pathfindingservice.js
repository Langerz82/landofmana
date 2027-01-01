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

    // maxGrids: how many grids to look in before giving up, each reaching further
    // around the two ends: 1 = 3 tiles, 2 = also 16 tiles, 3 = also 32 tiles.
    findPath(character, x, y, ignoreList, maxGrids = 3) {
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
            const shortGrid = pathfinder.getShortGrid(grid, fgpS, fgpE, 3);
            const sgrid = shortGrid.crop;
            const spS = shortGrid.substart;
            const spE = shortGrid.subend;
            // Exact (decimal) grid positions for A*, which handles sub-tile
            // start/end points itself. findDirectPath() below works on
            // the tile-snapped spS/spE.
            const gpS = [pS[0] / ts, pS[1] / ts];
            const gpE = [pE[0] / ts, pE[1] / ts];
            let subpath = null;

            if (G_DEBUG) {
                console.info('findDirectPath - spS:' + JSON.stringify(spS));
                console.info('findDirectPath - spE:' + JSON.stringify(spE));
            }
            subpath = pathfinder.findDirectPath(sgrid, spS, spE);

            if (subpath) {
                subpath = pathfinder.makeNodesMidPoints(subpath);
                subpath = pathfinder.dropUneededNodes(subpath);
                if (G_DEBUG)
                    console.info(
                        'findDirectPath - subpath:' + JSON.stringify(subpath)
                    );
                if (!pathfinder.isValidGridPath(sgrid, subpath)) {
                    console.error(Utils.captureStack());
                    return null;
                }
                let res = pathfinder.getFullFromShortPath(
                    subpath,
                    shortGrid.minX,
                    shortGrid.minY
                );
                res = this.startAtPosition(res, character.x, character.y);
                if (G_DEBUG)
                    console.info('findDirectPath - res:' + JSON.stringify(res));
                if (!pathfinder.isValidGridPath(map.grid, res, true)) {
                    console.error(Utils.captureStack());
                    return null;
                }
                return res;
            }

            if (!path) {
                subpath = pathfinder.findShortPath(
                    sgrid,
                    shortGrid.minX,
                    shortGrid.minY,
                    [gpS[0] - shortGrid.minX, gpS[1] - shortGrid.minY],
                    [gpE[0] - shortGrid.minX, gpE[1] - shortGrid.minY]
                );
                if (subpath)
                    path = pathfinder.getFullFromShortPath(
                        subpath,
                        shortGrid.minX,
                        shortGrid.minY
                    );
                if (G_DEBUG)
                    console.info(
                        'findPath - shortPath:' + JSON.stringify(path)
                    );
            }

            if (!path && maxGrids >= 2) {
                console.debug('findPath - no short path, looking further');
                const longGrid = pathfinder.getShortGrid(grid, fgpS, fgpE, 16);
                const lpS = [gpS[0] - longGrid.minX, gpS[1] - longGrid.minY];
                const lpE = [gpE[0] - longGrid.minX, gpE[1] - longGrid.minY];
                path = pathfinder.findShortPath(
                    longGrid.crop,
                    longGrid.minX,
                    longGrid.minY,
                    lpS,
                    lpE
                );
                if (path) {
                    path = pathfinder.dropUneededNodes(path);
                    path = pathfinder.getFullFromShortPath(
                        path,
                        longGrid.minX,
                        longGrid.minY
                    );
                }
                if (G_DEBUG)
                    console.info('findPath - longPath:' + JSON.stringify(path));
            }

            if (!path && maxGrids >= 3) {
                const wideGrid = pathfinder.getShortGrid(grid, fgpS, fgpE, 32);
                path = pathfinder.findShortPath(
                    wideGrid.crop,
                    wideGrid.minX,
                    wideGrid.minY,
                    [gpS[0] - wideGrid.minX, gpS[1] - wideGrid.minY],
                    [gpE[0] - wideGrid.minX, gpE[1] - wideGrid.minY]
                );
                if (path) {
                    path = pathfinder.dropUneededNodes(path);
                    path = pathfinder.getFullFromShortPath(
                        path,
                        wideGrid.minX,
                        wideGrid.minY
                    );
                }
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
