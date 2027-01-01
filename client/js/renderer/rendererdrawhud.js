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

// Debug/combat HUD text, terrain tile pass, FPS/coordinate readouts, cursor, announcement banner,
// and the letterbox cutscene bars (drawDebugInfo, drawCombatInfo, drawTerrain, drawCursor,
// drawAnnouncement, showCutScene/startCutScene/endCutScene). Added to Renderer.prototype by
// renderer.js.
/* global PIXI */
import { game } from '../context.js';
import Utils from '../utils.js';
import Container from './container.js';

export function installRendererDrawHud(proto) {
    // The FPS / coordinate readout is hidden unless turned on with the
    // "/debug on" chat command (chathandlercommands.js handleDebug).
    proto.drawDebugInfo = function () {
        const fps = this.getFPS(); // keeps counting frames while hidden
        let sprite = this.pxSprite['pc_coords'];
        if (!this.isDebugInfoVisible) {
            if (sprite) sprite.visible = false;
            return;
        }
        let debugInfo = '';
        debugInfo += fps + '\n';
        debugInfo += this.getCoordinates() + '\n';
        debugInfo += this.getRealCoordinates() + '\n';

        if (!sprite) {
            const style = new PIXI.TextStyle({
                fontFamily: 'GraphicPixel',
                fill: 'white',
                fontSize: 18,
                align: 'right',
                stroke: 'black',
                strokeThickness: 4
            });
            sprite = new PIXI.Text(debugInfo, style);
            sprite.anchor.set(1.0, 0);
            sprite.zIndex = 999;
            Container.HUD.addChild(sprite);
            this.pxSprite['pc_coords'] = sprite;
        }
        sprite.visible = true;
        sprite.text = debugInfo;
        sprite.x = ~~(this.renderer.screen.width / Container.HUD.scale.x);
        sprite.y = ~~(
            (this.renderer.screen.height / Container.HUD.scale.y) *
            0.06
        );
    };

    proto.drawCombatInfo = function () {
        const self = this;

        this.game.infoManager.forEachInfo(function (info) {
            const id = 'ci_' + info.id;

            let sprite = self.pxSprite[id];
            if (!sprite) {
                const style = new PIXI.TextStyle({
                    fontFamily: 'KomikaHand',
                    fill: info.fillColor,
                    fontSize: info.fontSize * self.scale,
                    align: 'center',
                    strokeThickness: 4
                });
                sprite = new PIXI.Text(info.value, style);
                sprite.anchor.set(0.5, 0);
                Container.HUD.addChild(sprite);
                self.pxSprite[id] = sprite;
            }
            const left = ~~((info.x - self.camera.x) * 3);
            const top = ~~((info.y - self.camera.y - self.tilesize) * 3);

            sprite.text = info.value;
            sprite.x = left;
            sprite.y = top;
            sprite.alpha = info.opacity;
        });
    };

    proto.getFPS = function () {
        const diffTime = Utils.getTime() - this.lastTime;

        if (diffTime >= 1000) {
            if (this.game.player.isMoving()) this.movingFPS = this.frameCount;
            this.realFPS = this.frameCount;
            this.frameCount = 0;
            this.lastTime = Utils.getTime();
        }
        this.frameCount++;
        return 'FPS: ' + this.realFPS;
    };

    proto.getCoordinates = function () {
        // on a section of a split map, show the position in the full map (the section's worldX/worldY offset)
        const m = game.currentMap;
        const realX = game.player.gx + ((m && m.worldX) || 0);
        const realY = game.player.gy + ((m && m.worldY) || 0);

        if (this.game.player) {
            return 'gx:' + realX + ',gy:' + realY;
        }
        return '';
    };

    proto.getRealCoordinates = function () {
        const realX = game.player.x;
        const realY = game.player.y;

        if (this.game.player) {
            return 'x:' + realX + ',y:' + realY;
        }
        return '';
    };

    proto.drawTerrain = function (ctx) {
        const self = this,
            mc = game.currentMap,
            tilesetwidth = this.tilesets[0].baseTexture.width / mc.tilesize;

        self.tilesetwidth = tilesetwidth;

        if (game.started) {
            game.camera.forEachVisibleValidPosition(
                function (x, y) {
                    if (mc.tileGrid[y][x] instanceof Array) {
                        for (let id of mc.tileGrid[y][x]) {
                            self.drawTile(
                                mc.isHighTile(id),
                                id,
                                x,
                                y
                            );
                        }
                    } else {
                        const id = mc.tileGrid[y][x];
                        if (id) {
                            self.drawTile(
                                mc.isHighTile(id),
                                id,
                                x,
                                y
                            );
                        }
                    }
                },
                0,
                null
            );
        }
    };

    // Announcement text: 20px on the page (the canvas has gameZoom pixels to
    // each page pixel), but no larger than 18 canvas pixels.
    const ANNOUNCEMENT_PX = 20;

    proto.drawAnnouncement = function () {
        const id = 'announcement_0';

        let sprite = this.pxSprite[id];

        const announce = this.announcement;
        if (!announce) return;

        if (!sprite) {
            const style = new PIXI.TextStyle({
                fontFamily: 'KomikaHand',
                fill: '#FFFF00',
                align: 'center',
                strokeThickness: 4
            });
            sprite = new PIXI.Text(announce[0], style);
            sprite.anchor.set(0.5, 0.5);
            sprite.zIndex = 1000000;
            Container.HUD2.addChild(sprite);
            this.pxSprite[id] = sprite;
        }
        sprite.style.fontSize = Math.min(18, Math.round(ANNOUNCEMENT_PX * this.gameZoom));
        sprite.text = announce[0];
        sprite.updateTransform();
        sprite.updateText();
        sprite.position.x = this.renderer.width / 2;
        sprite.position.y = this.renderer.height / 4;
    };

    proto.drawCursor = function () {
        if (game.isMobile) return;
        if (!this.game.currentCursor) return;

        const mx = game.mouse.x,
            my = game.mouse.y;
        const anim = game.currentCursor.currentAnimation;

        if (anim) {
            const frame = anim.currentFrame;
            this.drawSpriteHUD(
                game.currentCursor.pjsSprite,
                frame.x,
                frame.y,
                anim.width,
                anim.height,
                mx,
                my,
                anim.width,
                anim.height
            );
        }
    };
}
