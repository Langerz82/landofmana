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

// Mixin extracted from game.js/gameinteraction.js: click/rightClick/processInput input
// entry points.
// Applied onto Game.prototype via install*(...) call in game.js; not a standalone class.
import Item from '../entity/item.js';
import { game } from '../context.js';
import Utils from '../utils.js';

export function installGameInteractionInput(proto) {
    // Admin mode (the server tells us -- see clientcallbackssocial.js
    // onNotify): clicking an entity just targets it -- no walking to it,
    // talking, attacking or harvesting -- and selects it on the server by
    // sending "/select <entity id>" (gameserver packets/admincommands.js;
    // e.g. for /addquest). Item drops are left alone, so admins can still
    // pick things up. "/select" is only sent when the clicked entity isn't
    // the one already selected. Returns true when the click was handled.
    // The server still checks the player is an admin.
    proto.adminSelectEntity = function (entity) {
        const p = this.player;
        if (!p || !this.adminMode || !entity || entity === p) return false;
        if (entity instanceof Item) return false;
        p.setTarget(entity);
        if (this.adminSelected === entity) return true;
        this.adminSelected = entity;
        this.client.sendChat('/select ' + entity.id);
        return true;
    };

    proto.click = function () {
        // no clicking around while a teleport is under way (see gamemovement.js's freezeForTeleport())
        if (this.isTeleporting()) return;
        const pos = this.getMousePosition();
        const p = game.player;

        if (this.joystick && this.joystick.isActive()) return;

        if (p.dialogueEntity) {
            // FIX: was `if (game.tryShowDialogue());` - a stray semicolon turned
            // the if-body into an empty statement, so the `return;` below ran
            // unconditionally regardless of tryShowDialogue()'s result. That
            // meant ANY click while p.dialogueEntity was set (which stays set
            // for the duration of a quest-NPC conversation - see
            // clientcallbacksquest.js/gamedialogue.js) was swallowed entirely,
            // even after walking away from the NPC, blocking all
            // targeting/attacking/looting until the dialogue was formally
            // closed. gameinteractiontarget.js's own tryShowDialogue() call
            // site (`if (this.tryShowDialogue()) return;`) shows the intended
            // form: only short-circuit the click when a dialogue was actually
            // shown; otherwise fall through to normal click handling below.
            if (game.tryShowDialogue()) return;
        }

        if (p.movement.inProgress) return;

        for (let dialog of this.dialogs) {
            if (dialog.visible) dialog.hide();
        }

        let entity = this.getEntityAt(pos.x, pos.y);
        if (!entity && this.isMobile) {
            const entities = game.camera.getEntitiesAround(pos.x, pos.y, 16, [
                p
            ]);
            if (entities && entities.length > 0) {
                entity = entities[0];
            }
        }

        if (entity) {
            if (this.adminSelectEntity(entity)) return;
            if (this.isDesktop) {
                // Desktop: the mouse is already hovering (and, per
                // movecursor()/gamecursor.js, has already previewed and -- if
                // no target was set yet -- selected) whatever's under the
                // cursor. A click on it always sets it as the target and acts
                // on it immediately, in one step; there's no separate
                // "select, then click again to act" step to wait for like on
                // mobile below. lookAtEntity() is kept before processInput()
                // so the player is actually facing the target when the
                // interaction (attack/harvest/etc, gated on facing for melee
                // range - see canReach()/charactertargeting.js) fires.
                p.setTarget(entity);
                p.lookAtEntity(entity);
                this.processInput(pos.x, pos.y);
                return;
            }

            // Mobile: no hover, so tapping an entity already in reach acts on
            // it immediately, same as the desktop path above.
            if (p.isNextTooEntity(entity)) {
                p.setTarget(entity);
                p.lookAtEntity(entity);
                this.processInput(pos.x, pos.y);
                return;
            }
            // Otherwise the first tap just selects the entity as the target
            // (no processInput) -- a second tap landing back on it, handled
            // further below, is what actually acts on it.
            if (!p.hasTarget()) {
                p.setTarget(entity);
                return;
                // FIX: was `!=` - inconsistent with the strict `===` check for
                // the same comparison a few lines below (entity === p.target).
            } else if (entity !== p.target) {
                p.setTarget(entity);
                return;
            }
        } else {
            p.clearTarget();
        }

        // Second click landing back on the already-targeted entity ->
        // actually act on it, at the mouse's game/world coordinates
        // (pos.x/pos.y, already camera-adjusted by getMousePosition()
        // above -- not raw screen coordinates).
        if (entity && entity === p.target) {
            this.processInput(pos.x, pos.y);
            return;
        }

        this.clickMove = true;
        this.processInput(pos.x, pos.y);
        this.clickMove = false;
    };

    proto.rightClick = function () {
        // TODO Might have some use later.
    };

    proto.processInput = function (px, py) {
        const ts = this.tilesize;
        const p = this.player;

        if (!this.started || !this.player || this.player.isDead) return;

        px = Utils.clamp(0, this.currentMap.widthX, px);
        py = Utils.clamp(0, this.currentMap.heightY, py);

        let entity = p.hasTarget() ? p.target : this.getEntityAt(px, py);

        if (entity && !entity.isDying) {
            this.playerInteract(entity);
        } else {
            const gpos = Utils.getGridPosition(px, py);
            const colliding = this.currentMap.isColliding(px, py);
            const type = this.currentMap.getHarvestTileType(gpos);

            if (
                colliding &&
                type !== null &&
                this.canHarvestWith(type) &&
                p.isNextTooTile(px, py)
            ) {
                this.makePlayerHarvest(px, py);
                return;
            }

            if (this.clickMove) this.clickMoveTo(px, py);
        }
    };
}
