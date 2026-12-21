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

import astar from '../lib/astar.js';
import Utils from '../core/utils.js';
import { G_TILESIZE, G_DEBUG } from '../core/constants.js';
import { log } from '../core/context.js';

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

class Pathfinder {
    constructor(width, height) {
        this.width = width;
        this.height = height;
        this.grid = null;
        this.blankGrid = [];
        this.initBlankGrid_();
        this.ignored = [];
        this.included = [];
    }

    initBlankGrid_() {
        // NOTE: findIncompletePath_() has a second, independent problem
        // this doesn't fix: it also reads `this.grid[y][x]` directly, but
        // `this.grid` (distinct from `this.blankGrid` here) is initialized
        // to `null` in the constructor and -- confirmed via search -- never
        // assigned anywhere in this codebase (map/pathfindingservice.js,
        // the only caller of most of this class's other methods, always
        // passes its own `grid`/`map.grid` explicitly as a parameter
        // instead of ever setting `pathfinder.grid`). So findIncompletePath_()
        // would still throw (`Cannot read properties of null`) even with
        // blankGrid fixed, unless something starts assigning `this.grid`
        // first. Not guessing at that wiring here -- it's a real design
        // question (should findPath() set it? should callers?) outside what
        // a comment can safely infer -- flagging it for whoever actually
        // wires findIncompletePath_() up.
        for (let i = 0; i < this.height; i += 1) {
            this.blankGrid[i] = [];
            for (let j = 0; j < this.width; j += 1) {
                this.blankGrid[i][j] = 0;
            }
        }
    }

    /*
     * getPathSubDistance:
     * path - The path to check. x,y = x-position and y-position
     * of the final coordinate that should be in the path.
     */
    getPathSubDistance(path, x, y) {
        let count = 0;
        let n2 = null;

        if (!this.isInPath(path, [x, y])) return 0;

        for (const n1 of path) {
            if (n2) {
                if (
                    x === n1[0] &&
                    x === n2[0] &&
                    Utils.isBetween(y, n1[1], n2[1])
                ) {
                    count += Math.abs(n2[1] - y);
                    break;
                }
                if (
                    y === n1[1] &&
                    y === n2[1] &&
                    Utils.isBetween(x, n1[0], n2[0])
                ) {
                    count += Math.abs(n2[0] - x);
                    break;
                } else {
                    count += Math.abs(n1[0] - n2[0]) + Math.abs(n1[1] - n2[1]);
                }
            }
            n2 = n1;
        }
        if (G_DEBUG)
            console.info('pathfinder - getPathSubDistance: count=' + count);
        return count;
    }

    getPathDistance(path) {
        let n2 = null;
        let total = 0;
        for (const n1 of path) {
            if (n2) {
                total += Math.abs(n1[0] - n2[0]) + Math.abs(n1[1] - n2[1]);
            }
            n2 = n1;
        }
        return total;
    }

    getPathUntil(path, dist) {
        if (dist < 0) return null;

        const totalDist = this.getPathDistance(path);
        const subDist = totalDist - dist;
        let node2;
        const newPath = [];
        let subTotal = 0;
        for (const node1 of path) {
            if (node2) {
                const dx = Math.abs(node1[0] - node2[0]);
                const dy = Math.abs(node1[1] - node2[1]);
                subTotal += dx + dy;

                if (subTotal === subDist) {
                    newPath.push(node1.slice());
                    break;
                } else if (subTotal > subDist) {
                    const node3 = node1.slice();
                    const tdiff = subTotal - subDist;
                    if (dx > 0) {
                        node3[0] -= tdiff;
                    }
                    if (dy > 0) {
                        node3[1] -= tdiff;
                    }
                    newPath.push(node3);
                    break;
                }
            }
            node2 = node1;
            newPath.push(node1);
        }
        return newPath;
    }

    getSubPath(path, x, y) {
        if (!this.isInPath(path, [x, y])) return null;

        const lastnode = path[path.length - 1];
        if (x === lastnode[0] && y === lastnode[1]) {
            return path.map(function (arr) {
                return arr.slice();
            });
        }

        const dist = this.getPathDistance(path, x, y);
        return this.getPathUntil(path, dist);
    }

    isInPath(path, node) {
        let n2 = null;
        for (const n1 of path) {
            if (n2) {
                if (
                    (n1[0] === n2[0] &&
                        node[0] === n1[0] &&
                        Utils.isBetween(node[1], n1[1], n2[1])) ||
                    (n1[1] === n2[1] &&
                        node[1] === n1[1] &&
                        Utils.isBetween(node[0], n1[0], n2[0]))
                )
                    return true;
            }
            n2 = n1;
        }
        return false;
    }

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

    findNeighbourPath(start, end) {
        const ts = G_TILESIZE;

        // If its one space just return the start, end path.
        if (
            (Math.abs(start[0] - end[0]) <= ts &&
                Math.abs(start[1] - end[1]) === 0) ||
            (Math.abs(start[1] - end[1]) <= ts &&
                Math.abs(start[0] - end[0]) === 0)
        )
            return [
                [start[0], start[1]],
                [end[0], end[1]]
            ];

        return null;
    }

    getFullFromShortPath(subpath, offsetX, offsetY) {
        const ts = G_TILESIZE;
        if (subpath && subpath.length > 0) {
            const path = [];
            const len = subpath.length;
            for (let j = 0; j < len; ++j) {
                subpath[j][0] = (subpath[j][0] + offsetX) * ts;
                subpath[j][1] = (subpath[j][1] + offsetY) * ts;
            }
            if (G_DEBUG) console.info(JSON.stringify(subpath));
            return subpath;
        }
        return null;
    }

    findDirectPath(grid, start, end) {
        const dx = Math.abs(start[0] - end[0]);
        const dy = Math.abs(start[1] - end[1]);

        let mp = [start, end];
        if (dx === 0 || dy === 0) {
            if (this.isValidGridPath(grid, mp)) {
                if (G_DEBUG) log.info('validpath-fdp1:' + JSON.stringify(mp));
                return mp;
            }
        }

        mp = [start, [start[0], end[1]], end];
        if (G_DEBUG) log.info('mp:' + JSON.stringify(mp));
        if (this.isValidGridPath(grid, mp)) {
            if (G_DEBUG) log.info('validpath-fdp2:' + JSON.stringify(mp));
            return mp;
        }

        mp = [start, [end[0], start[1]], end];
        if (G_DEBUG) log.info('mp:' + JSON.stringify(mp));
        if (this.isValidGridPath(grid, mp)) {
            if (G_DEBUG) log.info('validpath-fdp3:' + JSON.stringify(mp));
            return mp;
        }
        return null;
    }

    makeNodesMidPoints(result) {
        // Make nodes mid-points.
        for (const node of result) {
            if (node[0] % 1 === 0) node[0] += 0.5;
            if (node[1] % 1 === 0) node[1] += 0.5;
        }
        return result;
    }

    _popAndPushNewNodeInPath(node, result) {
        result.shift();
        result.unshift([node[0], node[1]]);
        let it2 = null;
        for (const it of result) {
            if (it2) {
                if (~~it2[0] === ~~it[0]) it[0] = it2[0];
                else if (~~it2[1] === ~~it[1]) it[1] = it2[1];
                else {
                    break;
                }
            }
            it2 = it;
        }
    }

    convertPathToRealPath(result, start, end) {
        let temp = Utils.copy2DArray(result);

        if (temp.length === 2) {
            temp = Utils.copy2DArray([start, end]);
        } else {
            this._popAndPushNewNodeInPath(start, temp);
            temp.reverse();
            this._popAndPushNewNodeInPath(end, temp);
            temp.reverse();
        }

        temp = this.makeNodesMidPoints(temp);
        return temp;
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

    // start/end are decimal grid coordinates. lib/astar.js now returns the
    // finished path itself -- starting/ending exactly at start/end, axis-
    // aligned, turn nodes only -- so the old floor -> convertPathToRealPath()
    // -> dropUneededNodes() post-processing is no longer needed here.
    AStar(grid, start, end) {
        const path = astar.AStar(grid, start, end);
        if (path) {
            if (G_DEBUG) log.info(JSON.stringify(path));
            return path;
        }
        return null;
    }

    findShortPath(crop, offsetX, offsetY, start, end) {
        const path = this.AStar(crop, start, end);
        if (path && G_DEBUG) {
            console.info(
                'pathfinder.findShortPath - path: ' + JSON.stringify(path)
            );
        }
        return path;
    }

    findPath(grid, start, end, findIncomplete) {
        this.applyIgnoreList_(grid, true);
        this.applyIncludeList_(grid, true);

        const path = this.AStar(grid, start, end);
        if (path && G_DEBUG) {
            console.info('pathfinder.findPath - path: ' + JSON.stringify(path));
        }
        return path;
    }

    /**
     * Finds a path which leads the closest possible to an unreachable x, y position.
     *
     * Whenever A* returns an empty path, it means that the destination tile is unreachable.
     * We would like the entities to move the closest possible to it though, instead of
     * staying where they are without moving at all. That's why we have this function which
     * returns an incomplete path to the chosen destination.
     *
     * @private
     * @returns {Array} The incomplete path towards the end position
     */
    findIncompletePath_(start, end) {
        let perfect,
            x,
            y,
            incomplete = [];

        perfect = astar.AStar(this.blankGrid, start, end);

        for (let i = perfect.length - 1; i > 0; i -= 1) {
            x = perfect[i][0];
            y = perfect[i][1];

            if (this.grid[y][x] === 0) {
                incomplete = astar.AStar(this.grid, start, [x, y]);
                break;
            }
        }
        return incomplete;
    }

    /**
     * Removes colliding tiles corresponding to the given entity's position in the pathing grid.
     */
    ignoreEntity(entity) {
        if (entity) {
            this.ignored.push(entity);
        }
    }
    includeEntity(entity) {
        if (entity) {
            this.included.push(entity);
        }
    }

    applyIgnoreList_(grid, ignored) {
        for (const entity of this.ignored) {
            const x = entity.isMoving() ? entity.nextGridX : entity.gx;
            const y = entity.isMoving() ? entity.nextGridY : entity.gy;

            if (x >= 0 && y >= 0) {
                grid[y][x] = ignored ? 0 : 1;
            }
        }
    }

    applyIncludeList_(grid, included) {
        for (const entity of this.included) {
            const x = entity.isMoving()
                ? entity.path.length > 0
                    ? entity.path[entity.path.length - 1][0]
                    : entity.nextGridX
                : entity.gx;
            const y = entity.isMoving()
                ? entity.path.length > 0
                    ? entity.path[entity.path.length - 1][1]
                    : entity.nextGridY
                : entity.gy;

            if (x >= 0 && y >= 0) {
                grid[y][x] = included ? 1 : 0;
            }
        }
    }

    clearIgnoreList(grid) {
        this.applyIgnoreList_(grid, false);
        this.ignored = [];
    }

    clearIncludeList(grid) {
        this.applyIncludeList_(grid, false);
        this.included = [];
    }
}

export default Pathfinder;
