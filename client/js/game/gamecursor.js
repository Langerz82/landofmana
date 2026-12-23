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

// Mixin extracted from game.js: Cursor state: sprite cursors, hover-driven cursor logic, mouse->grid position helpers.
// Applied onto Game.prototype via install*(...) call in game.js; not a standalone class.
import Player from '../entity/player/player.js';
import { G_TILESIZE } from '../constants.js';
import Container from '../renderer/container.js';
import Utils from '../utils.js';
import log from '../log.js';

export function installGameCursor(proto) {
    proto.initCursors = function () {
        const sprite = this.sprites['cursors'];
        const target = this.sprites['target'];

        sprite.container = Container.HUD;
        target.container = Container.HUD;
        const pjsSprite = this.renderer.createSprite(sprite);
        sprite.pjsSprite = pjsSprite;
        target.pjsSprite = pjsSprite;

        this.cursorAnim = sprite.createAnimations();
        this.targetAnim = target.createAnimations();

        this.cursors['hand'] = sprite;
        this.cursors['sword'] = sprite;
        this.cursors['loot'] = sprite;
        this.cursors['arrow'] = sprite;
        this.cursors['talk'] = sprite;
        this.cursors['join'] = sprite;

        this.cursors['target'] = target;
    };

    proto.setCursor = function (name, orientation) {
        if (name in this.cursors) {
            this.currentCursor = this.cursors[name];
            this.currentCursor.setAnimation(name);
            this.currentCursorOrientation = orientation;
        } else {
            log.error('Unknown cursor name :' + name);
        }
    };

    proto.updateCursorLogic = function () {
        if (this.hoveringCollidingTile && this.started) {
            this.targetColor = 'rgba(255, 50, 50, 0.5)';
        } else {
            this.targetColor = 'rgba(255, 255, 255, 0.5)';
        }

        if (this.hoveringPlayer && this.started && this.player) {
            if (
                this.player.pvpFlag ||
                (this.namedEntity &&
                    this.namedEntity instanceof Player &&
                    this.namedEntity.isWanted)
            ) {
                this.setCursor('sword');
            } else {
                this.setCursor('hand');
            }
            this.hoveringTarget = false;
            this.hoveringMob = false;
        } else if (this.hoveringMob && this.started) {
            // Obscure Mimic.
            this.setCursor('sword');
            this.hoveringTarget = false;
            this.hoveringPlayer = false;
        } else if (this.hoveringNpc && this.started) {
            this.setCursor('talk');
            this.hoveringTarget = false;
        } else if ((this.hoveringItem || this.hoveringChest) && this.started) {
            this.setCursor('loot');
            this.hoveringTarget = false;
        } else if (this.currentCursor.currentAnimation.name !== 'hand') {
            this.setCursor('hand');
            this.hoveringTarget = false;
            this.hoveringPlayer = false;
        }
    };

    // Where the mouse (or a touch) is on the canvas, in its own pixels.
    proto.setMouse = function (x, y) {
        const r = this.renderer;
        const width = ~~(r.innerWidth * r.resolution) - 1;
        const height = ~~(r.innerHeight * r.resolution) - 1;
        this.mouse.x = ~~(Utils.clamp(0, width, x) / r.resolution / r.scale);
        this.mouse.y = ~~(Utils.clamp(0, height, y) / r.resolution / r.scale);
    };

    /**
     * Converts the current mouse position on the screen to world grid coordinates.
     * @returns {Object} An object containing x and y properties.
     */
    proto.getMouseGridPosition = function () {
        return { x: this.mouse.gx, y: this.mouse.gy };
    };

    proto.getMousePosition = function () {
        const r = this.renderer;
        const c = this.camera;
        let mx = this.mouse.x;
        let my = this.mouse.y;

        mx = mx + c.x;
        my = my + c.y;

        this.mouse.gx = Math.floor(mx / G_TILESIZE);
        this.mouse.gy = Math.floor(my / G_TILESIZE);

        return { x: mx, y: my };
    };

    /**
     *
     */
    proto.movecursor = function () {
        const pos = this.getMousePosition();
        const x = pos.x,
            y = pos.y;

        this.cursorVisible = true;

        if (!this.currentMap) return;

        if (
            this.currentMap.gridReady &&
            this.player &&
            this.isDesktop
        ) {
            this.hoveringMob = this.isMobAt(x, y);
            this.hoveringPlayer = this.isPlayerAt(x, y);
            this.hoveringItem = this.isItemAt(x, y);
            this.hoveringNpc = this.isNpcAt(x, y);
            // FIX (perf): was a second, identical `this.isPlayerAt(x, y)` call --
            // same x/y as hoveringPlayer just above, re-scanning every entity in
            // this.camera.entities again for nothing. Reuse the result.
            this.hoveringOtherPlayer = this.hoveringPlayer;
            this.hoveringChest = this.isChestAt(x, y);
            this.hoveringEntity = this.getEntityAt(x, y);

            // FIX (perf): was a duplicate `this.getEntityAt(x, y)` call --
            // same x/y already computed into this.hoveringEntity above.
            const entity = this.hoveringEntity;
            const hoveringValidEntity =
                entity &&
                (this.hoveringMob ||
                    this.hoveringPlayer ||
                    this.hoveringNpc ||
                    this.hoveringChest ||
                    this.hoveringOtherPlayer ||
                    this.hoveringItem);

            if (hoveringValidEntity) {
                // Not on mobile (this whole block is already gated on
                // `!this.renderer.mobile && !this.renderer.tablet` above),
                // hovering a valid entity, and no target set yet: preview it
                // in the hover-info GUI window (name/level/HP, via
                // settarget_callback -- see app/hud/targetframe.js), but
                // do NOT select it as the player's target. showTarget()
                // (charactertargeting.js) only tracks this.inspecting and
                // fires settarget_callback -- unlike setTarget(), it never
                // assigns this.target.
                //
                // If a target is already set, hovering leaves it alone
                // entirely -- it neither previews a different entity nor
                // touches the hover-info window, so it never steals/changes
                // an explicit combat target the player set by clicking or
                // attacking.
                if (!this.player.hasTarget()) {
                    this.player.showTarget(entity);
                    this.lastHovered = entity;
                }
            } else if (this.lastHovered && !this.player.hasTarget()) {
                // The mouse hovered off the entity hovering itself was
                // previewing (this.lastHovered) -- hide the hover-info GUI
                // window again (hideTarget() fires removetarget_callback,
                // which fades out the target frame -- see
                // app/hud/targetframe.js) without touching this.target,
                // which hovering never set in the first place. Gated on
                // `!hasTarget()` so this never fades out the window while it
                // is actually showing a real (click/attack-set) target.
                this.player.hideTarget();
                this.lastHovered = null;
            }
        }
    };

    /**
     * Fake a mouse move event in order to update the cursor.
     *
     * For instance, to get rid of the sword cursor in case the mouse is still hovering over a dying mob.
     * Also useful when the mouse is hovering a tile where an item is appearing.
     */
    proto.updateCursor = function () {
        this.movecursor();
        this.updateCursorLogic();
    };
}
