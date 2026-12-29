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

// The path, grid and orientation methods are in entitymovingpath.js, entitymovingspatial.js and
// entitymovingorientation.js, which add them to EntityMoving.prototype.
import Entity from '../entity.js';
import Transition from '../../../shared/js/transition.js';
import { installEntityMovingPath } from './entitymovingpath.js';
import { installEntityMovingSpatial } from './entitymovingspatial.js';
import { installEntityMovingOrientation } from './entitymovingorientation.js';
import Utils from '../../utils.js';

export default class EntityMoving extends Entity {
    constructor(id, type, mapIndex, kind, x, y) {
        super(id, type, mapIndex, kind, x, y);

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

    onRemove(callback) {
        this.remove_callback = callback;
    }

    setFreeze(ms, callback) {
        const self = this;
        // A pending shorter freeze must not end this one early.
        clearTimeout(this.freeze_callback);
        if (ms <= 0) {
            self.freeze = false;
            return;
        }
        this.freeze = true;
        this.freeze_callback = setTimeout(function () {
            self.freeze = false;
            if (callback) callback(self);
        }, ms);
    }

    /*******************************************************************************
     * END - Misc Functions.
     ******************************************************************************/
}

installEntityMovingPath(EntityMoving.prototype);
installEntityMovingSpatial(EntityMoving.prototype);
installEntityMovingOrientation(EntityMoving.prototype);
