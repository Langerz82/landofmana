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

import Camera from './camera.js';
import LoadData from './loaddata.js';
import SkillFx from './skillfx.js';

const checkAnnouncement = function (self) {
    self.announcement = null;
    const sprite = self.pxSprite['announcement_0'];
    if (sprite) sprite.visible = false;
    if (self.announcements.length > 0) {
        self.announcement = self.announcements.shift();
        if (sprite) sprite.visible = true;
    }
    setTimeout(
        function () {
            checkAnnouncement(self);
        },
        self.announcement ? self.announcement[1] : 5000
    );
};

// Renderer's methods are spread over several files; each install* call below adds one file's
// methods to Renderer.prototype.
import { installRendererScaling } from './rendererscaling.js';
import { installRendererDrawSprites } from './rendererdrawsprites.js';
import { installRendererDrawEntities } from './rendererdrawentities.js';
import { installRendererDrawBars } from './rendererdrawbars.js';
import { installRendererDrawNames } from './rendererdrawnames.js';
import { installRendererDrawHud } from './rendererdrawhud.js';
import { installRendererGuides } from './rendererguides.js';
import { game } from '../context.js';
import log from '../log.js';
import { G_TILESIZE } from '../constants.js';
import Container from './container.js';

export default class Renderer {
    constructor(game) {
        this.game = game;

        this.loadData = new LoadData();

        PIXI.settings.SCALE_MODE = PIXI.SCALE_MODES.HARD_EDGE;
        PIXI.settings.ROUND_PIXELS = false;
        PIXI.settings.SORTABLE_CHILDREN = true;

        PIXI.tilemap.Constant = {
            maxTextures: 8,
            bufferSize: 4096,
            boundSize: 4096,
            boundCountPerBuffer: 4,
            use32bitIndex: true,
            SCALE_MODE: PIXI.SCALE_MODES.LINEAR
        };
        PIXI.settings.PRECISION_FRAGMENT = PIXI.PRECISION.HIGH;

        WebFont.load({
            custom: {
                families: ['KomikaHand', 'GraphicPixel', 'AdvoCut']
            },
            inactive: function () {
                log.error('The fonts could not be loaded.');
            }
        });

        this.scale = this.getScaleFactor();

        this.resolution = 1;

        this.calcScreenSize(1);

        const renderer = new PIXI.autoDetectRenderer(
            this.innerWidth,
            this.innerHeight,
            {
                width: this.innerWidth,
                height: this.innerHeight,
                antialias: false,
                transparent: false,
                resolution: this.resolution,
                autoResize: true,
                class: 'clickable'
            }
        );
        this.renderer = renderer;
        // Assuming 'renderer' is your PIXI renderer object
        this.renderer.plugins.interaction.autoPreventDefault = false;

        this.jqCanvas = $('#canvas');
        this.jqCanvas.css({
            cursor: 'none'
        });

        // Used by rendererdrawhud.js.
        this.jqContainer = $('#container');

        log.info(
            'Renderer: ' +
                (this.renderer.type === PIXI.RENDERER_TYPE.WEBGL ? 'WebGL' : 'canvas')
        );

        this.renderer.view.style.position = 'absolute';
        this.renderer.view.style.display = 'block';
        this.renderer.view.id = 'game';

        this.docCanvas = document.getElementById('canvas');
        this.docCanvas.appendChild(this.renderer.view);
        this.docCanvas.firstElementChild.getContext('2d', {
            willReadFrequently: true
        });

        Container.STAGE.addChild(Container.BACKGROUND);
        Container.STAGE.addChild(Container.ENTITIES);
        Container.STAGE.addChild(Container.FOREGROUND);
        Container.STAGE.addChild(Container.HUD);
        Container.STAGE.addChild(Container.HUD2);

        Container.ENTITIES.sortableChildren = true;

        Container.BACKGROUND.zIndex = 1;
        Container.ENTITIES.zIndex = 2;
        Container.FOREGROUND.zIndex = 3;
        Container.HUD.zIndex = 4;
        Container.HUD2.zIndex = 5;

        this.guiScale = 3;
        this.scaleHUD = 1;
        this.gameScale = 3;

        Container.BACKGROUND.scale.x = this.gameScale;
        Container.BACKGROUND.scale.y = this.gameScale;
        Container.ENTITIES.scale.x = this.gameScale;
        Container.ENTITIES.scale.y = this.gameScale;
        Container.FOREGROUND.scale.x = this.gameScale;
        Container.FOREGROUND.scale.y = this.gameScale;
        Container.HUD.scale.x = this.scaleHUD;
        Container.HUD.scale.y = this.scaleHUD;
        Container.HUD2.scale.x = 1;
        Container.HUD2.scale.y = 1;

        // Skill particles, effect tints and effect icons (skillfx.js).
        this.skillFx = new SkillFx(this);

        Container.STAGE.interactive = false;
        Container.BACKGROUND.interactive = false;
        Container.ENTITIES.interactive = false;
        Container.FOREGROUND.interactive = false;
        Container.HUD.interactive = false;
        Container.HUD2.interactive = false;

        Container.STAGE.interactiveChildren = false;
        Container.BACKGROUND.interactiveChildren = false;
        Container.ENTITIES.interactiveChildren = false;
        Container.FOREGROUND.interactiveChildren = false;
        Container.HUD.interactiveChildren = false;
        Container.HUD2.interactiveChildren = false;

        this.resources = {};
        this.tiles = {};

        this.initFPS();
        this.tilesize = G_TILESIZE;

        this.upscaledRendering = true;
        this.rescaling = true;
        this.supportsSilhouettes = this.upscaledRendering;

        this.lastTime = 0;
        this.frameCount = 0;
        this.realFPS = 0;
        this.movingFPS = this.FPS;
        this.fullscreen = true;

        //Turn on or off Debuginfo (FPS Counter)
        this.isDebugInfoVisible = false;
        this.animatedTileCount = 0;
        this.highTileCount = 0;

        this.forceRedraw = true;


        this.announcements = [];

        this.createCamera();

        this.guiScale = this.getUiScaleFactor();

        this.textures = {};
        this.sprite = {};
        this.spriteTextures = {};

        this.blankFrame = false;

        this.pxSprite = {};

        this.colTotal = 0;

        this.pushAnnouncement('Welcome to Land Of Mana!', 5000);
        checkAnnouncement(this);

        this.gui = document.getElementById('gui');

        this.resizeCanvases(1);

        this.isDebugInfoVisible = false;
    }

    createCamera() {
        this.camera = new Camera(game, this);
        this.camera.focusEntity = game.player;
    }

    initFPS() {
        this.FPS = 60;
    }

    initPIXI() {
        this.tilesets = this.loadData.tilesets;
        this.tiles.BACKGROUND = new PIXI.tilemap.CompositeRectTileLayer(
            0,
            this.tilesets
        );
        this.tiles.FOREGROUND = new PIXI.tilemap.CompositeRectTileLayer(
            0,
            this.tilesets
        );

        this.tiles.BACKGROUND.interactive = false;
        this.tiles.FOREGROUND.interactive = false;

        this.tiles.BACKGROUND.interactiveChildren = false;
        this.tiles.FOREGROUND.interactiveChildren = false;

        Container.BACKGROUND.addChild(this.tiles.BACKGROUND);
        Container.FOREGROUND.addChild(this.tiles.FOREGROUND);

        // @pixi/tilemap 3.2 never sets a blend mode: it draws with whatever the previous draw left
        // in the WebGL state, so after additive sprites (skill particles, skillfx.js) the high
        // tiles looked washed out. Flush the pending sprite batch (it sets its own blend modes as
        // it draws), then go back to normal blending before each tile layer.
        for (const layer of [this.tiles.BACKGROUND, this.tiles.FOREGROUND]) {
            const render = layer.render.bind(layer);
            layer.render = function (r) {
                if (r.batch) r.batch.flush();
                if (r.state) r.state.setBlendMode(PIXI.BLEND_MODES.NORMAL);
                render(r);
            };
        }

        this.textStyleName = new PIXI.TextStyle({
            fontFamily: 'KomikaHand',
            stroke: 'black',
            strokeThickness: 3
        });
    }

    pushAnnouncement(text, duration) {
        this.announcements.push([text, duration]);
    }

    /*drawCollision: function () {
      var self = this,
          mc = this.game.currentMap,
          g = this.game;

      var color = 0xFF0000;
      if(g.started) {
        var index = 0;
        g.camera.forEachVisibleValidPosition(function(x, y) {
          if (mc.collisionGrid[y][x]) {
            self.drawCollisionTile(index++, x, y, color);
          }
        });

        for(var i=index; i < this.colTotal; ++i)
        {
          Container.COLLISION.removeChild(this.pxSprite["tc_"+i]);
          this.pxSprite["tc_"+i] = null;
        }
        this.colTotal = index;
      }
    },*/

    /*drawCollisionTile: function (index, x, y, color) {
      var ts = this.tilesize;

      x = (x * ts);
      y = (y * ts);

      var sprite = this.pxSprite["tc_"+index];
      if (!sprite)
      {
        var gfx = new PIXI.Graphics();
        var l = (this.tilesize >> 1);
        this.drawSquare(gfx, x, y, color, l, 1);
        var texture = this.renderer.generateTexture(gfx);
        var sprite = new PIXI.Sprite(texture);
        Container.COLLISION.addChild(sprite);
        this.pxSprite["tc_"+index] = sprite;
      }
      sprite.x = x;
      sprite.y = y;
    },*/

    renderStaticCanvases() {
        const c = this.camera;
        const fe = c.focusEntity;

        c.setRealCoords();

        // Only rebuild the grid when the camera has reached a new grid cell.
        const gx = fe ? fe.x >> 4 : this.fegx;
        const gy = fe ? fe.y >> 4 : this.fegy;
        if (
            this.forceRedraw ||
            (fe && (this.fegx !== gx || this.fegy !== gy))
        ) {
            const mc = game.currentMap;
            if (mc) mc.moveGrid();
            this.forceRedraw = true;
        }
        this.fegx = gx;
        this.fegy = gy;

        const go = this.setGridOffset();
        this.setTilesOffset(go[0], go[1]);

        if (this.forceRedraw) {
            this.refreshGrid();
        }
    }

    refreshGrid() {
        const mc = game.currentMap;

        // Optimization only redraw tilegrid if it has changed.
        if (typeof this.fnTileGridEqual === 'undefined') {
            this.fnTileGridEqual = function (tg1, tg2) {
                if (!(
                    tg1.length === tg2.length && tg1[0].length === tg2[0].length
                ))
                    return false;

                const ly = tg2.length;
                const lx = tg2[0].length;

                for (let y = 0; y < ly; ++y) {
                    for (let x = 0; x < lx; ++x) {
                        if (tg1[y][x] !== tg2[y][x]) return false;
                    }
                }
                return true;
            };
        }

        if (mc.tileGrid) {
            const cond = this.tileGrid
                ? this.fnTileGridEqual(this.tileGrid, mc.tileGrid)
                : false;
            if (!cond) {
                this.clearTiles();
                this.drawTerrain();
                this.tileGrid = mc.tileGrid.map((row) => row.slice());
            }
        }
    }

    clearTiles() {
        if (this.tiles.BACKGROUND) this.tiles.BACKGROUND.clear();
        if (this.tiles.FOREGROUND) this.tiles.FOREGROUND.clear();
        // The tiles were just wiped, so forget what was drawn: after a teleport on the same screen
        // the tiles can be identical, and refreshGrid() would skip drawing them.
        this.tileGrid = null;
    }

    /*clearFullTiles: function () {
      Container.BACKGROUND.children[0].clear();
      if (this.tiles.BACKGROUND) {
        this.tiles.BACKGROUND.clear();
      }
      Container.FOREGROUND.children[0].clear();
      if (this.tiles.FOREGROUND) {
        this.tiles.FOREGROUND.clear();
      }
    },*/

    clearEntities() {
        const self = this;
        this.skillFx.clear();
        self.camera.forEachInScreen(function (entity, id) {
            if (entity) {
                if (entity === game.player) return;
                self.removeEntity(entity);
            }
        });
    }

    renderFrame() {
        if (!game.ready || this.blankFrame) {
            Container.HUD.removeChildren();
            Container.HUD2.removeChildren();
            // Don't call Container.ENTITIES.removeChildren() here: the entities would keep their
            // cached sprites (entity.pjsSprites), so setSprite() would see no change and never add
            // them back. clearEntities(), which runs before blankFrame is set, removes them
            // properly.
            this.destroySprites();
            this.clearTiles();
            this.renderer.render(Container.STAGE);

            this.blankFrame = false;
            this.forceRedraw = true;
            this.drawEntity(game.player);
            game.initCursors();
            game.setCursor('hand');
            return;
        }

        if (
            !game.ready ||
            !game.player ||
            game.mapStatus < 2 ||
            !game.currentMap.gridReady ||
            this.tilesets.length === 0 ||
            !this.loadData.loaded
        ) {
            this.forceRedraw = true;
            return;
        }

        this.renderStaticCanvases();

        this.drawEntities();

        this.drawAnnouncement();

        this.drawBubbles();

        this.drawGuideArrows();

        this.skillFx.update();

        this.drawCombatInfo();
        this.drawDebugInfo();
        this.drawCursor();

        /*this.culler.cull(Container.STAGE, {
        "x":0,
        "y":0,
        "width": window.innerWidth,
        "height": window.innerHeight
      });*/

        this.renderer.render(Container.STAGE);


        this.forceRedraw = false;
    }
}

installRendererScaling(Renderer.prototype);
installRendererDrawSprites(Renderer.prototype);
installRendererDrawEntities(Renderer.prototype);
installRendererDrawBars(Renderer.prototype);
installRendererDrawNames(Renderer.prototype);
installRendererDrawHud(Renderer.prototype);
installRendererGuides(Renderer.prototype);
