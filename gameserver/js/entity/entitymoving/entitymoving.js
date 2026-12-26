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

// An entity that can move. Its methods are in three files, mixed in below:
//   entitymovingpath.js        finding and following paths
//   entitymovingspatial.js     free spots, neighbours, the next tile
//   entitymovingorientation.js which way it faces
import Entity from '../entity.js';
import Scheduler from '../../core/scheduler.js';
import Transition from './transition.js';
import Utils from '../../../shared/server/serverutils.js';
import { mixin } from '../../../shared/server/mixin.js';
import EntityMovingPath from './entitymovingpath.js';
import EntityMovingSpatial from './entitymovingspatial.js';
import EntityMovingOrientation from './entitymovingorientation.js';

class EntityMoving extends Entity {
    constructor(id, type, kind, x, y, map) {
        super(id, type, kind, x, y, map);

        // Speeds
        this.moveSpeed = 100;
        this.setMoveRate(this.moveSpeed);
        this.walkSpeed = 150;
        this.idleSpeed = Utils.randomRangeInt(750, 1000);

        this.step = 0;

        this.orientation = 2; // DOWN

        // Pathing
        this.movement = new Transition(this);
        this.moveCooldown = null;
        this.path = null;
        this.newDestination = null;
        this.interrupted = false;

        this.freeze = false;
    }

    /*******************************************************************************
     * BEGIN - Misc Functions.
     ******************************************************************************/

    setFreeze(ms, callback) {
        const self = this;
        if (ms <= 0) {
            self.freeze = false;
            return;
        }
        this.freeze = true;
        this.freeze_callback = Scheduler.schedule(function () {
            self.freeze = false;
            if (callback) callback(self);
        }, ms);
    }

    /*******************************************************************************
     * END - Misc Functions.
     ******************************************************************************/
}

mixin(EntityMoving, EntityMovingPath, EntityMovingSpatial, EntityMovingOrientation);

export default EntityMoving;
