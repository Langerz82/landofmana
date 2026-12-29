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

// Attacking, aggro and who is attacking. Added to Character.prototype by character.js.
import Timer from '../../../shared/js/timer.js';

export function installCharacterCombat(proto) {
    proto.hit = function (orientation) {
        const self = this;
        this.setOrientation(orientation || this.orientation);
        this.fsm = 'ATTACK';
        this.animate('atk', this.atkSpeed, 1, function () {
            self.fsm = 'IDLE';
            self.idle(self.orientation);
        });
        // makeAttack() only tells the server about the attack when this is true.
        return true;
    };

    proto.onDeath = function (callback) {
        this.death_callback = callback;
    };

    proto.disengage = function () {
        this.removeTarget();
    };

    proto.canAttack = function () {
        return !this.isDead && this.attackCooldown.tryUse();
    };

    proto.setAttackRate = function (rate) {
        this.attackCooldown = new Timer(rate);
    };

    proto.followAttack = function (entity) {
        const spot = this.getClosestSpot(entity, 1, this.attackRange);

        // 0 is a valid coordinate, so test for presence.
        if (spot && spot.x != null && spot.y != null) {
            this.moveTo_(spot.x, spot.y);
            return true;
        }
        return false;
    };

    /*******************************************************************************
     * END - Combat Functions.
     ******************************************************************************/
}
