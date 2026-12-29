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

import SharedPathfinder from '../../shared/js/pathfinder.js';
import Utils from '../../shared/server/serverutils.js';
import { G_TILESIZE, G_DEBUG } from '../core/constants.js';
import { log } from '../core/context.js';

// What only the server does with paths: how far along one a point is, and turning
// a part of the grid's path into one on the map.
class Pathfinder extends SharedPathfinder {
    debug(text, path) {
        if (G_DEBUG) log.info(text + JSON.stringify(path));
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

    getFullFromShortPath(subpath, offsetX, offsetY) {
        const ts = G_TILESIZE;
        if (subpath && subpath.length > 0) {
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

    makeNodesMidPoints(result) {
        // Make nodes mid-points.
        for (const node of result) {
            if (node[0] % 1 === 0) node[0] += 0.5;
            if (node[1] % 1 === 0) node[1] += 0.5;
        }
        return result;
    }
}

export default Pathfinder;
