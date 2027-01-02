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

import Utils from '../../shared/server/serverutils.js';
import { G_TILESIZE } from '../core/constants.js';

// Is (x, y) inside the ellipse centred on (cx, cy) with diameters w and h?
export function insideEllipse(x, y, cx, cy, w, h) {
    const rx = w / 2;
    const ry = h / 2;
    if (!(rx > 0 && ry > 0)) return false;
    const dx = (x - cx) / rx;
    const dy = (y - cy) / ry;
    return dx * dx + dy * dy < 1;
}

// IMPORTANT - X,Y are center cordinates for elipses only. For default rectangle its top-left.
class Area {
    constructor(map, id, x, y, width, height, elipse, excludeId) {
        this.id = id;
        this.gx = ~~(x / G_TILESIZE);
        this.gy = ~~(y / G_TILESIZE);

        this.x = x;
        this.y = y;

        this.width = width;
        this.height = height;

        this.map = map;

        this.elipse = elipse || false;
        this.excludeId = excludeId || -1;
        // Optional {x, y, w, h} (pixels): the only part of the area that may be
        // used. Set on an ellipse that crosses the edge of a split map's part
        // (map/mapgroup.js localizeArea()): the ellipse keeps its whole shape,
        // and spawns and roaming stay inside both it and this rectangle.
        this.clip = null;
    }

    _getRandomPosition(xandy, dist, threshold) {
        threshold = threshold || 100;
        const pos = {};

        let count = 0;

        const dw = dist.width;
        const dh = dist.height;
        // a cut ellipse picking a spot anywhere in itself: sample the part of
        // it that is left (its bounding box cut to the clip rectangle), so a
        // small piece of a big ellipse doesn't use up the tries on the rest
        const box = this.clip && this.elipse && xandy === this ? this._clippedBox() : null;
        while (count < threshold) {
            if (box) {
                pos.x = box.x + Utils.randomInt(Math.max(1, box.w));
                pos.y = box.y + Utils.randomInt(Math.max(1, box.h));
            } else if (this.elipse) {
                // An even spread over the ellipse: a random angle, and a
                // distance of sqrt(random) of the way out. (A plain random
                // distance bunched about half the spots into the middle
                // quarter of the area, since there is far less room near the
                // centre than near the edge.) dw/dh are the ellipse's
                // diameters, or twice the roaming distance around a mob.
                const a = Math.random() * 2 * Math.PI;
                const t = Math.sqrt(Math.random());
                pos.x = Math.round(xandy.x + (dw / 2) * t * Math.cos(a));
                pos.y = Math.round(xandy.y + (dh / 2) * t * Math.sin(a));
            } else if (xandy === this) {
                // anywhere in the rectangle: x, y is its corner
                pos.x = this.x + Utils.randomInt(Math.max(0, dw - 1));
                pos.y = this.y + Utils.randomInt(Math.max(0, dh - 1));
            } else {
                // as far as that around someone in it
                pos.x = xandy.x + Utils.randomInt(dw << 1) - dw;
                pos.y = xandy.y + Utils.randomInt(dh << 1) - dh;
            }

            pos.x = Utils.floorToGrid(pos.x, G_TILESIZE) + (G_TILESIZE >> 1);
            pos.y = Utils.floorToGrid(pos.y, G_TILESIZE) + (G_TILESIZE >> 1);

            if (!this.contains(pos.x, pos.y, 0)) {
                count++;
                continue;
            }

            if (this.map.isColliding(pos.x, pos.y)) {
                count++;
                continue;
            }
            break;
        }
        if (count >= threshold) {
            // (a mob with no spot to roam to just stays where it is)
            const log = xandy === this ? 'error' : 'debug';
            console[log]('_getRandomPosition exceeded:' + pos.x + ',' + pos.y);
            return null;
        }
        return pos;
    }

    _getRandomPositionForEntity(entity, dist, threshold) {
        return this._getRandomPosition(
            entity,
            { width: dist, height: dist },
            threshold
        );
    }

    _getRandomPositionInsideArea(threshold) {
        return this._getRandomPosition(this, this, threshold);
    }

    // Returns a spatially-prefiltered entity list, wide enough to safely
    // replace the full map-entities default for any candidate position this
    // area could ever generate: every candidate spaceEntityRandomApart() is
    // asked to dist-check is already filtered through contains() first (see
    // _getRandomPosition() above), so it's always within this area's own
    // true bounds -- only the `distTiles` search radius itself can reach
    // entities just outside them, which the radius computed below accounts
    // for.
    getNearbyEntities(distTiles) {
        let centerX, centerY, halfDiagonalTiles;
        if (this.elipse) {
            // Area.x/y ARE the center for an ellipse (see the class comment
            // at the top of this file); valid positions stay within
            // width/2 and height/2 of it (see contains() above).
            centerX = this.x;
            centerY = this.y;
            halfDiagonalTiles =
                Math.max(this.width, this.height) / 2 / G_TILESIZE;
        } else {
            // Area.x/y is the top-left corner for a rectangle; valid
            // positions stay within [x, x+width) x [y, y+height).
            centerX = this.x + this.width / 2;
            centerY = this.y + this.height / 2;
            halfDiagonalTiles =
                Math.sqrt(
                    Math.pow(this.width / 2, 2) + Math.pow(this.height / 2, 2)
                ) / G_TILESIZE;
        }
        // +1 tile of slack on top of the exact geometric bound, for rounding.
        const radiusTiles = Math.ceil(halfDiagonalTiles + distTiles) + 1;
        return this.map.entities.getEntitiesAround(
            { x: centerX, y: centerY },
            radiusTiles
        );
    }

    // The ellipse's bounding box cut to the clip rectangle (pixels).
    _clippedBox() {
        const x0 = Math.max(this.x - this.width / 2, this.clip.x);
        const y0 = Math.max(this.y - this.height / 2, this.clip.y);
        const x1 = Math.min(this.x + this.width / 2, this.clip.x + this.clip.w);
        const y1 = Math.min(this.y + this.height / 2, this.clip.y + this.clip.h);
        return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }

    // Does a path (pixel waypoints, as findPath() returns) stay inside this
    // area the whole way? Every tile each leg passes over is checked, not just
    // the waypoints. The tile the path starts on is skipped, so a mob that is
    // already standing just outside can still walk back in.
    containsPath(path) {
        if (!path || path.length === 0) return true;
        const ts = G_TILESIZE;
        const half = ts >> 1;
        const sx = Math.floor(path[0][0] / ts);
        const sy = Math.floor(path[0][1] / ts);
        for (let i = 1; i < path.length; ++i) {
            const ax = path[i - 1][0];
            const ay = path[i - 1][1];
            const bx = path[i][0];
            const by = path[i][1];
            const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / ts) * 2);
            for (let k = 0; k <= steps; ++k) {
                const tx = Math.floor((ax + ((bx - ax) * k) / steps) / ts);
                const ty = Math.floor((ay + ((by - ay) * k) / steps) / ts);
                if (tx === sx && ty === sy) continue;
                if (!this.contains(tx * ts + half, ty * ts + half, 0)) return false;
            }
        }
        return true;
    }

    contains(x, y, iteration) {
        if (
            this.clip &&
            (x < this.clip.x ||
                y < this.clip.y ||
                x >= this.clip.x + this.clip.w ||
                y >= this.clip.y + this.clip.h)
        )
            return false;
        if (!this.elipse) {
            return (
                x >= this.x &&
                y >= this.y &&
                x < this.x + this.width &&
                y < this.y + this.height
            );
        } else {
            // A true ellipse: (dx/rx)^2 + (dy/ry)^2 < 1, with rx/ry half the
            // width/height.
            return insideEllipse(x, y, this.x, this.y, this.width, this.height);
        }
    }
}

export default Area;
