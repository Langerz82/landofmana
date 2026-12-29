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

import EntityMoving from '../entitymoving/entitymoving.js';
// Attacking is in charactercombat.js and targeting in charactertargeting.js, which add their
// methods to Character.prototype below.
import { installCharacterCombat } from './charactercombat.js';
import { installCharacterTargeting } from './charactertargeting.js';
import Types from '../../../shared/js/gametypes.js';

export default class Character extends EntityMoving {
    constructor(id, type, mapIndex, kind) {
        super(id, type, mapIndex, kind);

        this.orientation = Types.Orientations.DOWN;

        // Speeds
        this.atkSpeed = 64;

        this.setAttackRate(64);

        // Combat
        this.target = null;

        // Health
        this.stats = {};
        this.stats.hp = 0;
        this.stats.hpMax = 0;
        this.stats.ep = 0;
        this.stats.epMax = 0;

        // Modes
        this.isDying = false;
        this.isDead = false;
        this.inspecting = null;
        this.isStunned = false;

        this.freeze = false;
    }

    /*******************************************************************************
     * BEGIN - Stat Functions.
     ******************************************************************************/
    getHpMax() {
        return this.stats ? this.stats.hpMax : 0;
    }

    getEpMax() {
        return this.stats ? this.stats.epMax : 0;
    }

    // ?? and not ||: an explicit 0 must not become the maximum.
    setHp(val) {
        val = val == null ? this.getHpMax() : val;
        this.stats.hp = val;
    }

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

    /*******************************************************************************
     * END - Stat Functions.
     ******************************************************************************/

    /*******************************************************************************
     * BEGIN - State Functions.
     ******************************************************************************/

    /**
     *
     */
    dead() {
        this.isDead = true;
        this.isDying = false;
        this.forceStop();
        this.freeze = true;
    }

    die(attacker) {
        this.forceStop();
        this.removeTarget();
        this.isDying = true;
        this.freeze = true;
        clearTimeout(this.moveTimeout);

        if (this.death_callback) {
            this.death_callback(attacker);
        }
    }

    /*******************************************************************************
     * END - State Functions.
     ******************************************************************************/

    /*******************************************************************************
     * BEGIN - Misc Functions.
     ******************************************************************************/

    onRemove(callback) {
        this.remove_callback = callback;
    }

    canMove() {
        return !this.isDead && this.moveCooldown.isOver();
    }

    forceStop() {
        this._forceStop();
        if (!this.isDying && !this.isDead && !this.hasAnimation('atk'))
            this.idle();
    }

    /*******************************************************************************
     * END - Misc Function.
     ******************************************************************************/
}

installCharacterCombat(Character.prototype);
installCharacterTargeting(Character.prototype);
