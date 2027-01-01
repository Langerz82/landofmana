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

// Health/harvest bars and the low-level target/square/bar-outline PIXI.Graphics primitives they're
// built from. Added to Renderer.prototype by renderer.js.
/* global PIXI */
import { G_TILESIZE } from '../constants.js';
import Container from './container.js';

export function installRendererDrawBars(proto) {
    proto.showHealthBar = function (entity) {
        if (!(entity.stats && entity.stats.hp)) return;

        const mod = entity.stats.hp / entity.stats.hpMax;
        if (mod === 1) this.removeHealthBar(entity.id);
        else this.showBar('healthbar', entity, mod, 0xff0000);
    };

    proto.showHarvestBar = function (entity) {
        const harvestTime = entity.harvestDuration;
        if (!harvestTime) return;

        const duration = Date.now() - entity.startHarvestTime;
        const mod = Math.min(duration, harvestTime) / harvestTime;
        if (mod < 1) this.showBar('harvestbar', entity, mod, 0x00ff00);
    };

    // A bar above an entity, `mod` (0 to 1) of it filled.
    proto.showBar = function (name, entity, mod, color) {
        const ts = G_TILESIZE;
        const s = this.gameScale;
        const eo = this.getEntityOffset();
        const x = (entity.x + eo[0]) * s;
        const y = (entity.y + eo[1] - ts - (ts >> 1)) * s;

        const outlineId = name + '_ol_' + entity.id;
        const innerId = name + '_il_' + entity.id;
        if (!this.pxSprite[outlineId]) {
            this.pxSprite[outlineId] = this.createBarOutline(x, y);
            this.pxSprite[innerId] = this.createBarInner(x, y, color);
        }
        const outline = this.pxSprite[outlineId];
        const inner = this.pxSprite[innerId];

        inner.zIndex = outline.zIndex = entity.y * (this.camera.gridW * ts) + entity.x;
        outline.x = x;
        outline.y = y;
        inner.x = x - ts * (s / 2);
        inner.y = y;
        inner.width = ts * s * mod;
    };

    proto.createBarOutline = function (x, y) {
        const gfx = new PIXI.Graphics();
        this.drawBarOutline(gfx, x, y);
        const tx = this.renderer.generateTexture(gfx);
        const sprite = new PIXI.Sprite(tx);
        sprite.anchor.set(0.5, 0.5);
        sprite.alpha = 0.75;
        Container.HUD.addChild(sprite);
        return sprite;
    };

    proto.createBarInner = function (x, y, color) {
        const gfx = new PIXI.Graphics();
        this.drawBarInner(gfx, x, y, color);
        const tx = this.renderer.generateTexture(gfx);
        const sprite = new PIXI.Sprite(tx);
        sprite.anchor.set(0, 0.5);
        sprite.alpha = 0.75;
        Container.HUD.addChild(sprite);
        return sprite;
    };

    proto.removeHealthBar = function (entityId) {
        this.removeSprite(Container.HUD, 'healthbar_ol_' + entityId);
        this.removeSprite(Container.HUD, 'healthbar_il_' + entityId);
    };

    proto.removeHarvestBar = function (entityId) {
        this.removeSprite(Container.HUD, 'harvestbar_ol_' + entityId);
        this.removeSprite(Container.HUD, 'harvestbar_il_' + entityId);
    };

    proto.drawBarOutline = function (gfx, x, y) {
        const gs = this.gameScale;
        const ts = G_TILESIZE;

        const w = ts * gs;
        const h = (ts >> 2) * gs;
        x = x - (w >> 1);
        y = y - (h >> 1);
        const border = 2;

        gfx.lineStyle(border, '#000000')
            .moveTo(x, y)
            .lineTo(x + w, y)
            .lineTo(x + w, y + h)
            .lineTo(x, y + h)
            .lineTo(x, y);

        return gfx;
    };

    proto.drawBarInner = function (gfx, x, y, color) {
        const gs = this.gameScale;
        const ts = G_TILESIZE;
        let w = ts * gs;
        let h = (ts >> 2) * gs;
        const border = 2;

        x += border >> 1;
        y += border >> 1;
        w -= border;
        h -= border;

        gfx.beginFill(color).drawRect(x, y, w, h).endFill();

        return gfx;
    };
}
