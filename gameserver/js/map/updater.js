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

import '../core/serverflag.js';
import UpdaterMovement from '../../shared/js/updatermovement.js';
import Utils from '../../shared/server/serverutils.js';
import { G_TILESIZE, G_DEBUG } from '../core/constants.js';
import Player from '../entity/player/player.js';

// Moves everyone on a map. When a step starts, and which way, is the same code as in
// the web client: shared/js/updatermovement.js. Here is what one pixel of it does.
class Updater extends UpdaterMovement {
    constructor(ws, map) {
        super();
        this.ws = ws;
        this.server = ws;
        this.map = map;
        this.time = Date.now();
        this.whoDist = 8 * G_TILESIZE;
    }

    // A player has come to `pos` on the axis they walk along: every whoDist, they
    // are told who is around.
    checkWho(c, pos) {
        if (pos % this.whoDist === 0) c.map.entities.processWho(c);
    }

    // TODO - Changed Path check is messy.
    charPath(c, x, y) {
        if (G_DEBUG && c.map.isCollidingPoint(x, y))
            console.error(Utils.captureStack());
        c.setPosition(x, y);
        return c.nextStep();
    }

    playerPath(c, x, y) {
        c.setPosition(x, y);
        return c.nextStep();
    }

    playerKey(c, x, y) {
        if (this.checkCollide(c, x, y)) {
            c.forceStop();
            c.packetHandler.worldActionHandler.processHarvest();
            return true;
        }
        c.startMoving = false;
        c.setPosition(x, y);
        return false;
    }

    update() {
        let m = null;

        this.time = Date.now();

        for (const entity of this.map.entities.characters.values()) {
            if (entity.isDead) {
                continue;
            }
            if (entity instanceof Player) {
                this.updatePlayerKeyMovement(entity);
                if (entity.path) this.updatePlayerPathMovement(entity);
            } else {
                if (entity.path) this.updateCharacterPathMovement(entity);
            }
            m = entity.movement;
            if (m && m.inProgress) {
                // (a stunned monster must not slide on)
                if (entity.freeze) m.hold();
                else m.step();
            }
        }
    }

    checkCollide(c, x, y) {
        if (c instanceof Player) {
            if (c.map.isColliding(x, y)) return true;
            if (c.holdingBlock) {
                const pos = c.nextTile();
                if (c.map.isColliding(pos[0], pos[1])) return true;
            }
            return false;
        }
    }
}

export default Updater;
