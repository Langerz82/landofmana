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

// Something that fights: players, mobs and walking NPCs. Its combat and target
// methods are mixed in below, from charactercombat.js and charactertargeting.js.
import EntityMoving from '../entitymoving/entitymoving.js';
import Utils from '../../../shared/server/serverutils.js';
import { mixin } from '../../../shared/server/mixin.js';
import CharacterCombat from './charactercombat.js';
import CharacterTargeting from './charactertargeting.js';
import { G_DEBUG } from '../../core/constants.js';
import { installEffectMods } from './effectstats.js';

class Character extends EntityMoving {
    constructor(id, type, kind, x, y, map) {
        super(id, type, kind, x, y, map);

        // Speeds
        this.atkSpeed = 100;
        this.moveSpeed = 100;
        this.setMoveRate(this.moveSpeed);
        this.walkSpeed = 150;
        this.idleSpeed = Utils.randomRangeInt(750, 1000);
        this.setAttackRate(1024);

        // Combat
        this.target = null;
        this.unconfirmedTarget = null;
        this.attackers = new Map();

        // Health
        this.stats = {};
        this.stats.hp = 0;
        this.stats.hpMax = 0;
        this.stats.ep = 0;
        this.stats.epMax = 0;
        installEffectMods(this);

        // Modes
        this.isDead = false;
        this.attackingMode = false;

        this.step = 0;

        this.orientation = 2;

        this.attackCooldown = null;
        this.moveCooldown = null;

        this.freeze = false;

        this.activeEffects = [];
        this.effects = {};
        this.invincible = false;

        this.mod = {
            accuracy: 1,
            damage: 1,
            defence: 1,
            attack: 1,
            attackTime: 1,
            crit: 1,
            dot: 0,
            dr: 0,
            time: 0,
            daze: 0,
            hate: 0
        };
    }

    /*******************************************************************************
     * BEGIN - State Functions.
     ******************************************************************************/

    hasWeapon() {
        return false;
    }

    /**
     *
     */

    die(attacker) {

        if (G_DEBUG) console.info('character, die: called.');
        // SECURITY: before forceStop(), which runs an attack queued while
        // walking -- a player killed on the move must not get a last hit in.
        this.isDead = true;
        this.forceStop();
        this.removeTarget();
        this.freeze = true;
        clearTimeout(this.moveTimeout);

        this.removeAttackers();
        this.endEffects();

        if (this.death_callback) {
            this.death_callback(attacker);
        }
    }

    // Ends each effect on THIS character only (SkillEffect.endFor()): an
    // area buff / debuff that also hit others keeps going for them. It used
    // to end the whole cast, so one party member dying ended the caster's
    // party buff on everyone.
    endEffects() {
        for (const skilleffect of this.activeEffects.slice()) {
            skilleffect.endFor(this);
        }
        this.activeEffects = [];
    }

    /*******************************************************************************
     * END - State Functions.
     ******************************************************************************/

    /*******************************************************************************
     * BEGIN - Misc Functions.
     ******************************************************************************/

    canMove() {
        return !this.isDead && this.moveCooldown.isOver();
    }

    clean() {
        this.forEachAttacker(function (attacker) {
            attacker.disengage();
            attacker.idle();
        });
    }

    /*******************************************************************************
     * END - Misc Function.
     ******************************************************************************/
}

mixin(Character, CharacterCombat, CharacterTargeting);

export default Character;
