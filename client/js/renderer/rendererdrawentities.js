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

// Entity sprite rendering/visibility (drawEntity, drawEntities, drawEntityTile,
// drawEntityTargetPos, entityVisible, removeEntity, removeEntityStuff, drawCenter). Added to
// Renderer.prototype by renderer.js.
import Item from '../entity/item.js';
import Entity from '../entity/entity.js';
import Player from '../entity/player/player.js';
import NpcMove from '../entity/npcmove.js';
import { game } from '../context.js';
import Container from './container.js';
import log from '../log.js';
/* global PIXI */

export function installRendererDrawEntities(proto) {
    proto.drawEntity = function (entity) {
        const sprite = entity.getSprite(),
            anim = entity.currentAnimation;

        entity.spriteChanged = true;

        if (!(anim && sprite)) return;

        const eo = this.getEntityOffset();
        let c = game.camera,
            frame = anim.currentFrame,
            s = 2,
            x = frame.x * s,
            y = frame.y * s,
            w = sprite.width,
            h = sprite.height,
            //offX = (sprite.width >> 1),
            //offY = (sprite.height >> 1),
            ts = this.tilesize,
            //tsh = ts >> 1,
            //ox = sprite.offsetX,
            //oy = sprite.offsetY,
            dx = entity.x,
            dy = entity.y,
            //dw = w,
            //dh = h,
            z = (entity.y * (c.gridW * ts) + entity.x) * 2,
            //tOff = 1.0*ts,
            ex = dx + eo[0],
            ey = dy + eo[1];

        /*if (entity === game.player) {
          this.pex = ex;
          this.pey = ey;
        }*/
        if (entity === game.player.target) {
            this.drawEntityTile(entity.id, ex, ey);
        } else {
            this.removeSprite(Container.ENTITIES, 'et_' + entity.id);
        }

        entity.fadeRatio = entity.getFadeRatio(this.game.currentTime);

        try {
            if (entity instanceof NpcMove) {
                ey -= ts >> 1;
            }
            this.drawSprite([
                entity.pjsSprites[0],
                x,
                y,
                w * s,
                h * s,
                ex,
                ey,
                w,
                h,
                entity.flipSpriteX,
                entity.flipSpriteY,
                z,
                0.5,
                0.5
            ]);
        } catch (err) {
            log.info(err.message);
            log.info(err.stack);
        }

        if (entity instanceof Player && !(entity.isDead || entity.isDying)) {
            const weapon = entity.getSprite(1);
            if (weapon) {
                const weaponAnimData = weapon.animationData[anim.name],
                    index = weaponAnimData
                        ? frame.index < weaponAnimData.length
                            ? frame.index
                            : frame.index % weaponAnimData.length
                        : 0,
                    wx = weapon.width * index * s,
                    wy = weapon.height * anim.row * s,
                    ww = weapon.width,
                    wh = weapon.height;

                // Dont need for now.
                const visible = !entity.hideWeapon;
                this.drawSprite([
                    entity.pjsSprites[1],
                    wx,
                    wy,
                    ww * s,
                    wh * s,
                    ex,
                    ey,
                    ww,
                    wh,
                    entity.flipSpriteX,
                    entity.flipSpriteY,
                    z + 1,
                    0.5,
                    0.5,
                    visible
                ]);
            }
        }
    };

    proto.drawEntities = function (dirtyOnly) {
        const self = this;
        if (game.player && game.player.startHarvestTime > 0)
            this.showHarvestBar(game.player);
        else if (game.player) {
            this.removeHarvestBar(game.player.id);
        }

        // Only hide the entities that left the screen since the last frame, rather than going
        // through every known one.
        const newlyVisible = {};

        // currentCameraArea lives directly on `currentMap` (map/mapobjects.js) -
        // it's a plain Map instance now (map/mapcamera.js's own render-grid/camera
        // logic is merged onto Map.prototype, see its own header comment). No
        // getMap(0)/null-map guard needed: currentCameraArea defaults to `null`
        // until the map's own data has loaded (see map.js's constructor), matching
        // the old default exactly.
        const currentCameraArea = game.currentMap.currentCameraArea;
        self.camera.forEachInScreen(function (entity, id) {
            if (!entity) return;

            newlyVisible[id] = true;

            let res = true;

            if (currentCameraArea)
            {
                // Only ask whether it's inside the bounds that frame the camera now.
                // getCurrentCameraArea() keeps a history for the entity the camera follows; calling
                // it for every entity here would overwrite that, and could hide the player where
                // two areas overlap.
                res = currentCameraArea.contains(entity);
                self.entityVisible(entity, res);

                // entityVisible() only hides the entity's own sprites. Its name and health bar are
                // only updated further down, which is skipped for a hidden entity, so remove them
                // here or they'd stay floating where it was.
                if (!res) {
                    self.removeEntityName(entity.id);
                    self.removeHealthBar(entity.id);
                }
            }

            if (res) {
                // (removeEntityStuff() below would only take them off again)
                if (!entity.isDying && !entity.isDead) {
                    self.drawEntityName(entity);
                    if (entity !== game.player) self.showHealthBar(entity);
                }

                if (entity instanceof Item) {
                    self.drawItem(entity);
                }
                if (entity instanceof Entity) {
                    self.entityVisible(entity, true);
                    if (!entity.isDead) self.drawEntity(entity);
                }
            }

            if (entity.isDying || entity.isDead) {
                self.removeEntityStuff(entity);
            }
        });

        if (this.lastVisibleEntities) {
            for (let id in this.lastVisibleEntities) {
                if (!newlyVisible[id]) {
                    // `id` is a for...in key (a string); entities are keyed by number.
                    const entity = game.entities.get(Number(id));
                    if (entity) {
                        this.entityVisible(entity, false);
                        this.removeEntityName(entity.id);
                        this.removeHealthBar(entity.id);
                    }
                }
            }
        }
        this.lastVisibleEntities = newlyVisible;
    };

    proto.drawEntityTile = function (index, x, y) {
        const ts = this.tilesize;

        let sprite = this.pxSprite['et_' + index];
        if (!sprite) {
            const gfx = new PIXI.Graphics();
            const l = this.tilesize >> 1;
            gfx.lineStyle(2, 0x00ff00).drawRoundedRect(
                x - l,
                y - l,
                l << 1,
                l << 1,
                4
            );
            const texture = this.renderer.generateTexture(gfx);
            sprite = new PIXI.Sprite(texture);
            Container.ENTITIES.addChild(sprite);
            this.pxSprite['et_' + index] = sprite;
            sprite.anchor.set(0.5);
            sprite.z = y * (this.camera.gridW * ts) + x;
            sprite.alpha = 0.6;
        }
        sprite.x = x;
        sprite.y = y;
    };

    proto.entityVisible = function (entity, flag) {
        for (let pjsSprite of entity.pjsSprites) {
            if (pjsSprite === null) continue;
            pjsSprite.renderable = flag;
            pjsSprite.visible = flag;
        }
    };

    proto.removeEntity = function (entity) {
        // PIXI keeps a sprite's texture (a copy of its own, createSprite()) until it is
        // destroyed: without that, every monster that came and went stayed in memory.
        entity.pjsSprites = entity.pjsSprites.map((sprite) => {
            if (sprite) sprite.destroy({ texture: true }); // (off the stage too; not the image)
            return null;
        });
        this.removeEntityName(entity.id);
        this.removeSprite(Container.ENTITIES, 'et_' + entity.id);
        this.removeSprite(Container.ENTITIES, 'etp_' + entity.id);
        this.removeHealthBar(entity.id);
    };

    proto.removeEntityStuff = function (entity) {
        this.removeHealthBar(entity.id);
        this.removeEntityName(entity.id);

        // Hide the weapon of a player.
        if (entity instanceof Player) {
            entity.pjsSprites[1].renderable = false;
            entity.pjsSprites[1].visible = false;
        }
    };
}
