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

// A character's health, energy and attacks. Mixed into Character on both sides.
// The gameserver's own js/entity/character/charactercombat.js adds damage and the
// list of attackers.
import Timer from '../../timer.js';
import { IS_SERVER } from '../../serverflag.js';

export default class SharedCharacterCombat {
    getHpMax() {
        return this.stats ? this.stats.hpMax : 0;
    }

    getEpMax() {
        return this.stats ? this.stats.epMax : 0;
    }

    // == null and not ||: an explicit 0 must not become the maximum.
    setHpMax(val) {
        val = val == null ? this.getHpMax() : val;
        this.stats.hpMax = val;
        this.stats.hp = val;
    }

    setEpMax(val) {
        val = val == null ? this.getEpMax() : val;
        this.stats.epMax = val;
        this.stats.ep = val;
    }

    setAttackRange(range) {
        this.attackRange = range;
    }

    hit(orientation) {
        this.setOrientation(orientation);
        if (IS_SERVER) {
            this.stop();
            return;
        }
        this.fsm = 'ATTACK';
        this.animate('atk', this.atkSpeed, 1, () => {
            this.fsm = 'IDLE';
            this.idle(this.orientation);
        });
        // makeAttack() only tells the server about the attack when this is true.
        return true;
    }

    onDeath(callback) {
        this.death_callback = callback;
    }

    disengage() {
        if (IS_SERVER) this.attackingMode = false;
        this.removeTarget();
    }

    canAttack() {
        return !this.isDead && this.attackCooldown.tryUse();
    }

    setAttackRate(rate) {
        this.attackCooldown = new Timer(rate);
    }

    // Goes to the nearest spot to attack `entity` from. Returns that spot, or
    // null if there is none.
    followAttack(entity) {
        const spot = this.getClosestSpot(entity, 1, this.attackRange);

        // 0 is a valid coordinate, so test for presence.
        if (spot && spot.x != null && spot.y != null) {
            this.moveTo_(spot.x, spot.y);
            return spot;
        }
        return null;
    }
}
