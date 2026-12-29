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

import Timer from '../../shared/js/timer.js';
import Utils from '../utils.js';
import AppearanceData from '../data/appearancedata.js';
import { game } from '../context.js';
import { G_TILESIZE } from '../constants.js';
import Types from '../../shared/js/gametypes.js';
import log from '../log.js';

export default class Entity {
    constructor(id, type, mapIndex, kind) {
        this.id = id;
        this.type = type;
        this.mapIndex = mapIndex;
        this.kind = kind;

        // Renderer
        this.sprites = [null];
        this.oldSprites = [null];
        this.pjsSprites = [null];

        this.flipSpriteX = false;
        this.flipSpriteY = false;
        this.animations = null;
        this.currentAnimation = null;

        // Modes
        this.isLoaded = false;
        this.visible = true;

        this.prevOrientation = null;
        this.name = '';

        this.fadingTime = 1000;
        this.fadingTimer = new Timer(this.fadingTime, Utils.getTime());
        this.lockfadeIn = false;

        this.x = 0;
        this.y = 0;
        this.gx = 0;
        this.gy = 0;

        this.orientation = 2;
    }

    /* Sprite and Animation - START */
    hasAnimation(type) {
        if (!this.currentAnimation) return false;
        return this.currentAnimation.name.indexOf(type) === 0;
    }

    animate(animation, speed, count, onEndCount) {
        const oriented = ['atk', 'walk', 'idle'],
            o = this.orientation || Types.Orientations.DOWN;

        this.flipSpriteX = false;
        this.flipSpriteY = false;

        if (oriented.includes(animation)) {
            animation +=
                '_' +
                (o === Types.Orientations.LEFT
                    ? 'right'
                    : Types.getOrientationAsString(o));
            this.flipSpriteX = this.orientation === Types.Orientations.LEFT;
        }

        this.setAnimation(animation, speed, count, onEndCount);
    }

    setSprite(sprite, index) {
        index = index || 0;
        if (!sprite) {
            log.error(this.id + ' : sprite is null', true);
            throw 'Sprite error';
        }

        if (sprite === this.sprites[index]) return;

        this.oldSprites[index] = this.sprites[index];

        this.sprites[index] = sprite;

        const pjsSprite = this.pjsSprites[index];
        if (!pjsSprite)
            this.pjsSprites[index] = game.renderer.createSprite(sprite);
        else
            this.pjsSprites[index] = game.renderer.changeSprite(
                this.sprites[index],
                pjsSprite
            );

        // The main sprite Animations are used only.
        if (index === 0) this.animations = sprite.animations;

        this.isLoaded = true;
        if (this.ready_func) {
            this.ready_func();
        }
    }

    restoreSprite(index) {
        index = index || 0;
        const tmp = this.oldSprites[index];
        if (tmp) this.setSprite(tmp, index);
    }

    getSprite(index) {
        index = index || 0;
        return this.sprites[index];
    }

    getAnimationByName(name) {
        let animation = null;

        if (name in this.animations) {
            animation = this.animations[name];
        } else {
            const e = new Error();
            log.error(e.stack);
            log.info('No animation called ' + name);
            return null;
        }
        return animation;
    }

    setAnimation(name, speed, count, onEndCount) {
        const self = this;

        if (this.isLoaded) {
            const alreadyPlaying =
                this.currentAnimation && this.currentAnimation.name === name;

            // A one-shot animation (count > 0, e.g. "atk") that has finished is started again, even
            // though the same one is already set: a second attack in the same direction has to
            // play. While it is still mid-swing it's left alone, or a hit() that comes slightly
            // early would restart the swing. Looping animations (count 0) just carry on.
            if (alreadyPlaying && (!count || this.currentAnimation.count > 0)) {
                return;
            }

            if (
                (this.isDying || this.isDead) &&
                this.currentAnimation &&
                this.currentAnimation.name === 'death'
            )
                return;

            // Every animation switch comes through here. When an unfinished "atk" is cut short
            // (forceStop() or lookAt() going back to idle), its completion callback never runs, and
            // that is what sets fsm back from "ATTACK" - without which the character can't move
            // again. So do it here.
            if (
                this.fsm === 'ATTACK' &&
                !alreadyPlaying &&
                this.currentAnimation &&
                this.currentAnimation.name.indexOf('atk') === 0
            ) {
                this.fsm = 'IDLE';
            }

            const template = this.getAnimationByName(name);

            if (template) {
                // Clone: the templates on the Sprite are shared by every entity with that
                // appearance, and each one needs its own frame count and completion callback.
                if (!alreadyPlaying) {
                    this.currentAnimation = template.clone();
                }
                this.currentAnimation.reset();
                this.currentAnimation.setSpeed(speed);
                this.currentAnimation.setCount(
                    count ? count : 0,
                    onEndCount ||
                        function () {
                            self.idle(self.orientation);
                        }
                );
            }
        } else {
            this.log_error('Not ready for animation');
        }
    }

    getSpriteName(spriteNum) {
        const data = AppearanceData[spriteNum];
        return data ? data.sprite : null;
    }

    setVisible(value) {
        this.visible = value;
    }

    isVisible() {
        return this.visible;
    }

    getFadeRatio(time) {
        if (this.lockfadeIn === true) return 1.0;

        if (this.fadingTimer.isOver(time)) {
            this.lockfadeIn = true;
            return 1.0;
        }
        return this.fadingTimer.getRatio(time);
    }

    /* Sprite and Animation - END */

    setPosition(x, y) {
        this._setPosition(x, y);
    }

    _setPosition(x, y) {
        const ts = G_TILESIZE;

        this.x = x;
        this.y = y;

        const gx = ~~(x / ts);
        const gy = ~~(y / ts);

        this.gx = gx;
        this.gy = gy;
    }

    setPositionSpawn(x, y) {
        this.setPosition(x, y);

        this.spawnGx = this.gx;
        this.spawnGy = this.gy;
    }

    ready(f) {
        this.ready_func = f;
    }

    onRemove(callback) {
        this.remove_callback = callback;
    }

    getTilePositionNextTo(orientation, dist) {
        orientation = orientation || this.orientation;
        dist = (dist || 1) * G_TILESIZE;

        const pos = [this.x, this.y];
        switch (orientation) {
            case 3:
                pos[0] -= dist;
                break;
            case 4:
                pos[0] += dist;
                break;
            case 1:
                pos[1] -= dist;
                break;
            case 2:
                pos[1] += dist;
                break;
        }
        return pos;
    }

    isWithinDist(x, y, dist) {
        dist = dist || G_TILESIZE;
        const rd = Utils.realDistance([this.x, this.y], [x, y]);
        return rd <= dist;
    }

    isWithinDistEntity(entity, dist) {
        return this.isWithinDist(entity.x, entity.y, dist);
    }

    isNextTooEntity(entity) {
        return this.isWithinDist(entity.x, entity.y, G_TILESIZE);
    }

    isNextTooTile(x, y) {
        const tileCenter = Utils.fixGridPosition(G_TILESIZE, x, y);
        return this.isWithinDist(tileCenter.x, tileCenter.y, G_TILESIZE);
    }

    isAdjacentEntity(entity, dist = G_TILESIZE) {
        const dx = Math.abs(this.x - entity.x);
        const dy = Math.abs(this.y - entity.y);
        return dx + dy <= dist;
    }

    isOverPosition(x, y) {
        return this.isWithinDist(x, y, G_TILESIZE >> 1);
    }

    isOverlappingEntity(entity) {
        return this.isWithinDist(entity.x, entity.y, G_TILESIZE - 1);
    }

    isOverlapping(entities) {
        for (const entity of entities) {
            if (!entity || this === entity) continue;
            if (this.isOverlappingEntity(entity)) {
                return true;
            }
        }
        return false;
    }

    clean() {}
}
