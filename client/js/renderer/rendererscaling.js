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

// Zoom/scale/layout math: calcScreenSize, getGameZoom/getGuiZoom,
// rescale/centerStage/guiResize/resizeCanvases, camera<->screen offset helpers, tile grid scroll
// offsets. Added to Renderer.prototype by renderer.js.
import { game } from '../context.js';
import { G_TILESIZE } from '../constants.js';
import Container from './container.js';
import log from '../log.js';

export function installRendererScaling(proto) {
    proto.calcScreenSize = function (zoomMod) {
        this.gameZoom = this.getGameZoom(zoomMod);
        this.gameWidth = window.innerWidth;
        this.gameHeight = window.innerHeight;
        this.innerWidth = ~~(this.gameWidth * this.gameZoom);
        this.innerHeight = ~~(this.gameHeight * this.gameZoom);
    };

    proto.getScaleFactor = function () {
        return 3;
    };

    proto.getUiScaleFactor = function () {
        return 3;
    };

    proto.getIconScaleFactor = function () {
        return 3;
    };

    proto.getGuiZoom = function () {
        const w = window.innerWidth,
            h = window.innerHeight;

        let zoom = 1;

        if (game.isMobile) {
            zoom *= 0.75;
        } else if (game.isTablet) {
            zoom *= 1;
        } else {
            if ((w < 500 && h < 1000) || (w < 1000 && h < 500)) zoom *= 0.75;
            else if (w <= 1500 || h <= 870) zoom *= 1;
            else zoom *= 1.25;
        }
        return zoom;
    };

    proto.getGameZoom = function (zoomMod) {
        zoomMod = zoomMod || 1;
        const w = window.innerWidth,
            h = window.innerHeight;

        let zoom = 1;

        if (game.isMobile) {
            zoom *= 1.2;
        } else if (game.isTablet) {
            zoom *= 0.9;
        } else {
            if ((w < 500 && h < 1000) || (w < 1000 && h < 500)) zoom *= 1.2;
            else if (w <= 1500 || h <= 870) zoom *= 0.9;
            else zoom *= 0.8;
        }
        return zoom * zoomMod;
    };

    proto.rescale = function () {
        this.scale = this.getScaleFactor();

        this.initFPS();

        if (this.game.ready && this.game.renderer) {
            this.game.inventory.scale = this.getUiScaleFactor();
        }

        this.renderer.resize(this.innerWidth, this.innerHeight);
        this.renderer.resolution = 1;
    };

    proto.centerStage = function () {
        const zoom = 1 / this.gameZoom;
        const rw = ~~this.renderer.width;
        const rh = ~~this.renderer.height;

        // No "!important" here: jQuery's .css() would silently drop the value. The transform origin
        // has to be the top left, as #gui's is in main.css, because left/top 0 assumes it.
        this.jqCanvas.css({
            left: '0px',
            top: '0px',
            width: rw + 'px',
            height: rh + 'px',
            transformOrigin: 'top left',
            transform: 'scale(' + zoom + ')'
        });
    };

    proto.guiResize = function () {
        const guizoom = this.getGuiZoom();

        const w = Math.round($(window).width() / guizoom);
        const h = Math.round($(window).height() / guizoom);

        this.gui.width = w;
        this.gui.height = h;
        this.gui.style.width = w + 'px';
        this.gui.style.height = h + 'px';
        log.debug('#gui set to ' + this.gui.width + ' x ' + this.gui.height);

        this.gui.style.transform = 'scale(' + guizoom + ')';
    };

    proto.resizeCanvases = function (zoomMod) {
        zoomMod = zoomMod || 1;

        this.calcScreenSize(zoomMod);

        this.guiResize();

        this.rescale();
        this.centerStage();

        this.camera.rescale();
        this.camera.setRealCoords();

        this.forceRedraw = true;
    };

    proto.getEntityOffset = function () {
        const cv = this.getCameraView();
        return [cv[0], cv[1]];
    };

    proto.getCameraView = function () {
        const c = this.camera;

        const x = -c.x;
        const y = -c.y;

        return [x, y];
    };

    proto.setGridOffset = function () {
        const c = this.camera;
        const fe = c.focusEntity;
        if (!fe) return;

        this.sox = fe.x % G_TILESIZE;
        this.soy = fe.y % G_TILESIZE;

        /*if (this.sox != this.sox2 || this.soy != this.soy2)
      {
        console.error("NOT EQUAL");
      }*/

        if (!c.scrollX) this.sox = 0;
        if (!c.scrollY) this.soy = 0;

        return [this.sox, this.soy];
    };

    proto.setTilesOffset = function (x, y) {
        const c = game.camera,
            gs = this.gameScale;

        x = -x;
        y = -y;

        // Move the tile layer by the gap between where the player wants the camera (rx) and where
        // it is (sx), so the map eases to a stop at its edge. Depends on canScrollX/canScrollY
        // (whether the map can scroll on this axis at all), not scrollX/scrollY, which are also
        // false while a large map is at its edge - just when this is needed. On an axis that never
        // scrolls, sx is fixed and the gap would only grow.
        const mx = c.canScrollX ? Math.abs(c.rx - c.sx) : 0;
        const my = c.canScrollY ? Math.abs(c.ry - c.sy) : 0;

        let offX = -c.wOffX;
        let offY = -c.wOffY;

        if (c.canScrollX && c.rx < c.sx) {
            offX = Math.min(offX + mx, 0);
        }
        if (c.canScrollY && c.ry < c.sy) {
            offY = Math.min(offY + my, 0);
        }
        // Only at the near edges. At the far ones gcex/gcey already include the wOffX/wOffY buffer,
        // so camera and tiles stop at the same moment; easing here too would slide the tiles on
        // under entities that have stopped.

        x += offX;
        y += offY;

        this.hOffX = x;
        this.hOffY = y;

        x *= gs;
        y *= gs;

        Container.BACKGROUND.x = x;
        Container.BACKGROUND.y = y;
        Container.FOREGROUND.x = x;
        Container.FOREGROUND.y = y;
    };
}
