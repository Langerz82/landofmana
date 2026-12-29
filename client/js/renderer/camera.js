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

import Entity from '../entity/entity.js';
import { game } from '../context.js';
import { G_TILESIZE } from '../constants.js';
import Utils from '../utils.js';
import log from '../log.js';

export default class Camera {
    constructor(game, renderer) {
        this.game = game;
        this.renderer = renderer;

        this.x = 0;
        this.y = 0;

        this.tilesize = this.renderer.tilesize;

        this.rescale();

        this.entities = {};
        this.outEntities = {};

        this.scrollX = true;
        this.scrollY = true;
    }

    rescale(gridW, gridH) {
        const gs = this.renderer.gameScale;
        const w = this.renderer.innerWidth;
        const h = this.renderer.innerHeight;
        log.debug('camera: w=' + w + ',h=' + h);
        const ts = G_TILESIZE;
        const tsgs = ts * gs;
        this.gridW = Math.ceil(w / tsgs);
        this.gridH = Math.ceil(h / tsgs);
        this.gridW += this.gridW % 2 ? 1 : 0;
        this.gridH += this.gridH % 2 ? 1 : 0;

        this.gridWE = this.gridW + 2;
        this.gridHE = this.gridH + 2;

        this.screenW = w;
        this.screenH = h;

        log.debug(
            'camera: this.screenW=' +
                this.screenW +
                ',this.screenH=' +
                this.screenH
        );

        this.screenX = ~~(this.screenW / gs);
        this.screenY = ~~(this.screenH / gs);
        const tScreenW = this.gridWE * tsgs;
        const tScreenH = this.gridHE * tsgs;

        this.wOffX = ~~((tScreenW - this.screenW) / (2 * gs));
        this.wOffY = ~~((tScreenH - this.screenH) / (2 * gs));
        log.debug(
            'camera: this.wOffX=' + this.wOffX + ',this.wOffY=' + this.wOffY
        );

        log.debug('---------');
        log.debug('W:' + this.gridW + ' H:' + this.gridH);

        const mc = game.currentMap;
        if (mc) {
            // The scroll bounds come from the grid sizes above, and rescale() also runs with the
            // map loaded (window resize).
            mc._updateScrollBounds();
            mc._initGrids();
            mc.moveGrid(true);
        }

        if (game.client) {
            const arr = [
                ['screenWidth', this.gridWE],
                ['screenHeight', this.gridHE]
            ];
            game.client.sendConfig(arr);
        }
    }

    setRealCoords() {
        const mc = game.currentMap;
        const fe = this.focusEntity;

        const hgw = ~~(this.screenX / 2);
        const hgh = ~~(this.screenY / 2);

        if (!fe) return;

        const x = fe.x - hgw;
        const y = fe.y - hgh;

        // Whether the map is even big enough to scroll on this axis at all (as
        // opposed to `scrollX`/`scrollY` below, which is a per-frame "currently at
        // the edge of an otherwise-scrollable map" flag). rendererscaling.js's
        // setTilesOffset() needs this distinction: it must keep its near-edge
        // smoothing for a normal large map that's momentarily clamped at an edge,
        // but must skip that smoothing on an axis that never scrolls because the
        // map doesn't fill the screen.
        this.canScrollX = mc.gcex >= mc.gcsx;
        this.canScrollY = mc.gcey >= mc.gcsy;

        // An axis the map (or the active cameraArea's room) doesn't fill is centred rather than
        // clamped: gcex/gcey are then below gcsx/gcsy, and clamping would pin the camera to one
        // edge.
        // Start from the same tile position (ox/oy) as mapcamera.js's _updateGrid(), and keep
        // this.x == ox * tilesize + wOffX as in the normal case below. Taking the midpoint in
        // pixels instead drifts half a tile from the tile layer.
        // The scroll range (scrollGx0..scrollGx1 and its pixel form gcsx..gcex) is the whole map's,
        // or the active cameraArea's.
        const scrollCols = mc.scrollGx1 - mc.scrollGx0 + 1;
        const scrollRows = mc.scrollGy1 - mc.scrollGy0 + 1;

        this.x =
            mc.gcex < mc.gcsx
                ? (mc.scrollGx0 + ~~((scrollCols - this.gridWE) / 2)) *
                      G_TILESIZE +
                  this.wOffX
                : Utils.clamp(mc.gcsx, mc.gcex, x);
        this.y =
            mc.gcey < mc.gcsy
                ? (mc.scrollGy0 + ~~((scrollRows - this.gridHE) / 2)) *
                      G_TILESIZE +
                  this.wOffY
                : Utils.clamp(mc.gcsy, mc.gcey, y);

        this.rx = x;
        this.ry = y;

        // From the near edge of the scroll range, which isn't 0 in a cameraArea.
        const tMinX = mc.gcsx + this.wOffX,
            tMaxX = mc.gcex + this.wOffX,
            tMinY = mc.gcsy + this.wOffY,
            tMaxY = mc.gcey + this.wOffY;

        // scrollX/scrollY: whether rendererscaling.js's setGridOffset() keeps the part-tile offset
        // (sox/soy). The two ends differ on purpose. gcex/gcey already include the wOffX/wOffY
        // buffer, so at the far edge it stops exactly where this.x/this.y do. gcsx/gcsy don't, so
        // at the near edge it stops at tMinX/tMinY, together with the rx < sx / ry < sy easing in
        // setGridOffset(). Using gcsx/gcsy there makes the map jump a few pixels as the player
        // leaves the edge.
        this.scrollX = x > tMinX && x <= mc.gcex;
        this.scrollY = y > tMinY && y <= mc.gcey;

        this.sx =
            tMaxX < tMinX
                ? ~~((tMinX + tMaxX) / 2)
                : Utils.clamp(tMinX, tMaxX, x);
        this.sy =
            tMaxY < tMinY
                ? ~~((tMinY + tMaxY) / 2)
                : Utils.clamp(tMinY, tMaxY, y);

        this.gx = this.x >> 4;
        this.gy = this.y >> 4;
    }

    forEachVisibleValidPosition(callback) {
        if (!this.gridWE || !this.gridHE) return;

        const h = this.gridHE;
        const w = this.gridWE;
        for (let y = 0; y < h; ++y) {
            for (let x = 0; x < w; ++x) {
                callback(x, y);
            }
        }
    }

    isVisible(entity, extra) {
        extra = extra || 0;
        if (!entity) return false;
        if (entity.mapIndex !== game.mapIndex) return false;
        return this.isVisiblePosition(entity.x, entity.y, extra);
    }

    isVisiblePosition(x, y, extra) {
        extra = extra * this.tilesize || 0;
        const mc = game.currentMap;
        // The map's full extent in pixels. (Its widthX/heightY are where the last column/row *starts*, so
        // using them here counted anything on a map's last row or column - e.g. a player arriving on a split
        // map's bottom edge row - as off screen: it wasn't drawn, and removeObsoleteEntities() dropped it.)
        const mapW = mc && mc.tileDataLoaded ? mc.width * G_TILESIZE : 0;
        const mapH = mc && mc.tileDataLoaded ? mc.height * G_TILESIZE : 0;
        const minX = Math.max(0, this.x - extra);
        const minY = Math.max(0, this.y - extra);
        const maxX = Math.min(mapW, this.x + this.screenX + extra);
        const maxY = Math.min(mapH, this.y + this.screenY + extra);

        return y.between(minY, maxY) && x.between(minX, maxX);
    }

    forEachInScreenArray(entity) {
        const entities = [];
        entity = entity || this.focusEntity;

        const tsh = G_TILESIZE >> 1;
        const x = (this.gridW - 1) * tsh;
        const y = (this.gridH - 1) * tsh;

        this.forEachInScreen(function (entity2) {
            if (entity2 === entity) return;
            if (
                Math.abs(entity.x - entity2.x) < x &&
                Math.abs(entity.y - entity2.y) < y
            )
                entities.push(entity2);
        });
        return entities;
    }

    forEachInScreen(callback) {
        for (let id in this.entities) {
            const entity = this.entities[id];
            if (entity && entity instanceof Entity) {
                callback(entity, id);
            }
        }
    }

    getEntitiesAround(x, y, dist, exclude = []) {
        const minx = x - dist;
        const miny = y - dist;
        const maxx = x + dist;
        const maxy = y + dist;

        const entities = [];
        for (let id in this.entities) {
            const entity = this.entities[id];
            if (entity && entity instanceof Entity) {
                const ex = entity.x;
                const ey = entity.y;
                if (exclude.indexOf(entity) >= 0) continue;

                if (ex >= minx && ex <= maxx && ey >= miny && ey <= maxy)
                    entities.push(entity);
            }
        }
        return entities;
    }
}
