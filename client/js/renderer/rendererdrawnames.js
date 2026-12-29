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

// Entity name labels and speech bubbles (drawEntityName, removeEntityName, drawBubbles, drawBubble,
// removeBubble). Added to Renderer.prototype by renderer.js.
import Item from '../entity/item.js';
import ItemLoot from '../data/itemlootdata.js';
import Player from '../entity/player/player.js';
import Mob from '../entity/mob.js';
import { game } from '../context.js';
import { G_TILESIZE } from '../constants.js';
import Types from '../../shared/js/gametypes.js';
import ItemTypes from '../../shared/js/itemtypes.js';
import Container from './container.js';
/* global PIXI */

export function installRendererDrawNames(proto) {
    proto.drawEntityName = function (entity) {
        let color = '#FFFFFF';
        let name = '';

        // Not only while moving: no other branch here matches a player, so a standing one would
        // lose its name.
        if (entity instanceof Player && !entity.isDead) {
            color =
                entity.id === this.game.playerId
                    ? '#ffff00'
                    : entity.admin
                      ? '#ff0000'
                      : '#fcda5c';

            name = entity.name;
        } else if (entity instanceof Mob) {
            const mobLvl = entity.level;
            let playerLvl;

            color = '#FFFF00';
            // Red only if it would attack us on sight: aggressive, and we're
            // at most double its level (gameserver mobai.js checkAggro).
            playerLvl = game.player ? game.player.level : 0;
            if (entity.isAggressive && mobLvl * 2 >= playerLvl)
                color = '#FF3333';

            name = 'Level ' + entity.level;
        } else if (
            entity.type === Types.EntityTypes.NPCSTATIC ||
            entity.type === Types.EntityTypes.NPCMOVE
        ) {
            // Same colour as the NPC's guide arrow: gold = go back to it
            // (quest reward / hand-in), green = the main story leads to it,
            // cyan = new quest, white = quest in progress or nothing more for us.
            const state = game.getNpcGuideState(entity);
            color =
                state === 'return'
                    ? '#ffd23f'
                    : state === 'story'
                      ? '#4dff6a'
                      : state === 'available'
                        ? '#00ffff'
                        : '#ffffff';
            name = entity.name;
        } else if (entity instanceof Item) {
            const item = entity;
            if (ItemTypes.isEquipment(item.kind)) {
                name = ItemTypes.getLevelByKind(item.kind) + '+' + item.count;
            } else if (ItemTypes.isLootItem(item.kind)) {
                if (item.count > 1) name = item.count + 'x ';
                name += ItemLoot[item.kind - 1000].name;
            } else if (
                ItemTypes.isConsumableItem(item.kind) ||
                ItemTypes.isCraftItem(item.kind)
            ) {
                if (item.count > 1) name = item.count + 'x ';
                name += ItemTypes.KindData[item.kind].name;
            } else {
                name =
                    ItemTypes.KindData[item.kind].modifier + '+' + item.count;
            }
        }
        const s = this.gameScale;
        const eo = this.getEntityOffset();
        const spriteKey = 'en_' + entity.id;
        let sprite = this.pxSprite[spriteKey];

        const ts = this.tilesize;
        const x = (entity.x + eo[0]) * s;
        const y = (entity.y + eo[1] - ts) * s;

        if (!sprite) {
            const style = new PIXI.TextStyle({
                fontFamily: 'KomikaHand',
                fill: color,
                fontSize: 5 * this.scale,
                align: 'center',
                strokeThickness: 4
            });
            sprite = new PIXI.Text(name, style);
            sprite.anchor.set(0.5, 0.5);
            sprite.interactive = false;
            sprite.interactiveChildren = false;

            Container.HUD.addChild(sprite);
            this.pxSprite[spriteKey] = sprite;
        }
        if (sprite.style.fill !== color) sprite.style.fill = color;
        sprite.text = name;
        sprite.visible = true;
        sprite.zIndex = entity.y * (this.camera.gridW * ts) + entity.x;
        sprite.x = x;
        sprite.y = y;
    };

    proto.removeEntityName = function (entityId) {
        this.removeSprite(Container.HUD, 'en_' + entityId);
    };

    proto.drawBubbles = function () {
        Object.values(game.bubbleManager.bubbles).forEach((bubble) =>
            this.drawBubble(bubble)
        );
    };

    proto.drawBubble = function (bubble) {
        const eo = this.getEntityOffset();
        const ts = G_TILESIZE;
        const s = this.scale;
        const id = 'bub_' + bubble.id;
        let sprite = this.pxSprite[id];
        let x = (bubble.entity.x + eo[0]) * s;
        let y = (bubble.entity.y + eo[1]) * s;
        if (!sprite) {
            const gfx = new PIXI.Graphics();
            gfx.beginFill(0xffffff);
            gfx.lineStyle(2, 0x000000);

            let tw = Math.min(bubble.content.length * 12 * s, 80 * s);
            const style = new PIXI.TextStyle({
                fontFamily: 'KomikaHand',
                fill: 0x000000,
                fontSize: 5 * this.scale,
                align: 'center',
                wordWrap: true,
                wordWrapWidth: ~~(tw * 1.3),
                fontWeight: 900,
                strokeThickness: 0
            });

            const txt = new PIXI.Text(bubble.content, style);

            x = (bubble.entity.x + eo[0] - ts / 2) * s;
            y = (bubble.entity.y + eo[1] - tw / 2) * s;

            const th = ~~(txt.height * 1.25);
            tw = ~~(tw * 0.75);

            gfx.drawEllipse(x, y, tw, th);
            gfx.endFill();

            // Draw speech triangle.
            gfx.beginFill(0xffffff);
            gfx.moveTo(x, y + th * 1.5);
            gfx.lineTo(x - ts / 3, y + th);
            gfx.lineTo(x + ts / 3, y + th);
            gfx.lineTo(x, y + th * 1.5);
            gfx.endFill();

            // Hack cover speech triangle and ellipse join.
            gfx.lineStyle(2, 0xffffff);
            gfx.moveTo(x - ts / 3, y + th);
            gfx.lineTo(x + ts / 3, y + th);

            const texture = this.renderer.generateTexture(gfx);

            sprite = new PIXI.Sprite(texture);
            sprite.cullable = true;
            sprite.anchor.set(0.5, 0.5);
            sprite.alpha = 0.85;

            txt.anchor.set(0.5, 0.35);
            txt.position.y = -(th / 2);

            sprite.addChild(txt);
            Container.HUD.addChild(sprite);
            this.pxSprite[id] = sprite;
        }

        sprite.anchor.set(0.5, 0.5);
        const os = (ts / 2) * s;
        x -= os;
        y -= sprite.height / 2 + os * 2;
        sprite.x = x;
        sprite.y = y;
    };

    proto.removeBubble = function (bubble) {
        this.removeSprite(Container.HUD, 'bub_' + bubble.id);
    };
}
