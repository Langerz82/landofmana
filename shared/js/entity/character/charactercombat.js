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

// A character's bars (health) and attacks. Mixed into Character on both sides.
// The gameserver's own js/entity/character/charactercombat.js adds damage and the
// list of attackers.
import Timer from '../../timer.js';
import { IS_SERVER } from '../../serverflag.js';
import Types from '../../gametypes.js';

export default class SharedCharacterCombat {
    // The maximum of one of Types.Bars. Players and mobs work theirs out.
    getBarMax(bar) {
        return this.stats ? this.stats[bar + 'Max'] : 0;
    }

    // Also fills the bar. == null and not ||: an explicit 0 must not become the
    // maximum.
    setBarMax(bar, val) {
        val = val == null ? this.getBarMax(bar) : val;
        this.stats[bar + 'Max'] = val;
        this.stats[bar] = val;
    }

    // Every bar to its maximum, worked out again (a level-up).
    setBarsMax() {
        for (const bar of Types.Bars) this.setBarMax(bar);
    }

    getHpMax() {
        return this.getBarMax('hp');
    }

    setHpMax(val) {
        this.setBarMax('hp', val);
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

    // Goes to the nearest spot to attack `entity` from: one with nothing solid in
    // between. Returns that spot, or null if there is none.
    followAttack(entity) {
        const spot = this.getClosestSpot(entity, 1, this.attackRange, (x, y) =>
            this.hasClearShot(x, y, entity.x, entity.y)
        );

        // 0 is a valid coordinate, so test for presence.
        if (spot && spot.x != null && spot.y != null) {
            this.moveTo_(spot.x, spot.y);
            return spot;
        }
        return null;
    }
}
