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

// Finding a way over a map's collision grid (grid[y][x], true where nothing can
// walk), and checking one. The gameserver and the web client each add what only
// they need (js/map/pathfinder.js of each).

import astar from './astar.js';
import { G_TILESIZE } from './constants.js';

// Kept outside isValidGridPath(), the busiest part of path finding, so nothing is created per call.
function gridCollidesOnAxis(grid, n1, n2, n3, axisX) {
    n1 = Math.floor(n1);
    n2 = Math.floor(n2);
    n3 = Math.floor(n3);
    const i1 = Math.min(n1, n2),
        i2 = Math.max(n1, n2);
    if (axisX) {
        for (let i = i1; i <= i2; i++) {
            if (grid[n3][i]) return false;
        }
    } else {
        for (let i = i1; i <= i2; i++) {
            if (grid[i][n3]) return false;
        }
    }
    return true;
}

function gridCollidesX(grid, x1, x2, y) {
    return gridCollidesOnAxis(grid, x1, x2, y, true);
}

function gridCollidesY(grid, y1, y2, x) {
    return gridCollidesOnAxis(grid, y1, y2, x, false);
}

export default class Pathfinder {
    constructor(width, height) {
        this.width = width;
        this.height = height;
        this.grid = null;
    }

    // For a log, where debug logging is on: only then is `path` made into text.
    debug(text, path) {}

    isValidPath(path) {
        let pnode = null;
        if (!Array.isArray(path) || path.length < 2) return false;
        for (const node of path) {
            if (pnode) {
                if (pnode[0] === node[0] && pnode[1] === node[1]) return false;
                if (pnode[0] !== node[0] && pnode[1] !== node[1]) {
                    return false;
                }
            }
            pnode = node;
        }
        return true;
    }

    isValidGridPath(grid, path, isRealPath) {
        const ts = G_TILESIZE,
            ly = grid.length,
            lx = grid[0].length;

        const path2 = [];
        for (let i = 0; i < path.length; i++) path2[i] = path[i].slice();

        if (isRealPath) {
            for (const coord of path2) {
                coord[0] /= ts;
                coord[1] /= ts;
            }
        }

        let pCoord = null;

        for (const coord of path2) {
            if (coord[1] < 0 || coord[1] >= ly) return false;
            if (coord[0] < 0 || coord[0] >= lx) return false;

            if (pCoord) {
                if (coord[0] !== pCoord[0] && coord[1] !== pCoord[1])
                    return false;
                if (Math.abs(coord[0] - pCoord[0]) > 0) {
                    if (!gridCollidesX(grid, pCoord[0], coord[0], coord[1]))
                        return false;
                } else if (Math.abs(coord[1] - pCoord[1]) > 0) {
                    if (!gridCollidesY(grid, pCoord[1], coord[1], coord[0]))
                        return false;
                }
            }
            pCoord = coord;
        }
        return true;
    }

    // from https://chatgpt.com/c/6a3db155-e5c4-83ec-8fac-a774dc81df12
    getShortGrid(grid, start, end, e = 0) {
        const h = grid.length,
            w = grid[0].length;
        const minX = Math.max(Math.min(~~start[0], ~~end[0]) - e, 0);
        const maxX = Math.min(
            Math.max(Math.ceil(start[0]), Math.ceil(end[0])) + e,
            w - 1
        );
        const minY = Math.max(Math.min(~~start[1], ~~end[1]) - e, 0);
        const maxY = Math.min(
            Math.max(Math.ceil(start[1]), Math.ceil(end[1])) + e,
            h - 1
        );

        const crop = Array.from(
            { length: maxY - minY + 1 },
            (_, y) => new Uint8Array(grid[minY + y].slice(minX, maxX + 1))
        );

        return {
            crop,
            minX,
            minY,
            substart: [start[0] - minX, start[1] - minY],
            subend: [end[0] - minX, end[1] - minY]
        };
    }

    findDirectPath(grid, start, end) {
        const dx = Math.abs(start[0] - end[0]);
        const dy = Math.abs(start[1] - end[1]);

        let mp = [start, end];
        if (dx === 0 || dy === 0) {
            if (this.isValidGridPath(grid, mp)) {
                this.debug('validpath-fdp1:', mp);
                return mp;
            }
        }

        mp = [start, [start[0], end[1]], end];
        this.debug('mp:', mp);
        if (this.isValidGridPath(grid, mp)) {
            this.debug('validpath-fdp2:', mp);
            return mp;
        }

        mp = [start, [end[0], start[1]], end];
        this.debug('mp:', mp);
        if (this.isValidGridPath(grid, mp)) {
            this.debug('validpath-fdp3:', mp);
            return mp;
        }
        return null;
    }

    dropUneededNodes(path) {
        if (!Array.isArray(path) || path.length < 2) return path;

        const result = [path[0]];

        for (let i = 1; i < path.length; i++) {
            const curr = path[i];
            const prev = result[result.length - 1];

            // Remove consecutive duplicates.
            if (curr[0] === prev[0] && curr[1] === prev[1]) continue;

            result.push(curr);

            // If we have three nodes, see if the middle one is unnecessary.
            while (result.length >= 3) {
                const a = result[result.length - 3];
                const b = result[result.length - 2];
                const c = result[result.length - 1];

                // Remove b if all three are on the same horizontal or vertical line.
                if (
                    (a[0] === b[0] && b[0] === c[0]) ||
                    (a[1] === b[1] && b[1] === c[1])
                ) {
                    result.splice(result.length - 2, 1);
                } else {
                    break;
                }
            }
        }

        return result;
    }

    // start/end are decimal grid coordinates. shared/js/astar.js returns a finished
    // path: starting/ending exactly at start/end, axis-aligned, turn nodes
    // only.
    AStar(grid, start, end) {
        return astar.AStar(grid, start, end) || null;
    }

    findShortPath(crop, offsetX, offsetY, start, end) {
        const path = this.AStar(crop, start, end);
        if (path) this.debug('pathfinder.findShortPath - path: ', path);
        return path;
    }

    findPath(grid, start, end, findIncomplete) {
        const path = this.AStar(grid, start, end);
        if (path) this.debug('pathfinder.findPath - path: ', path);
        return path;
    }
}
