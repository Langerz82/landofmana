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

// Split (see charactercombat.js/charactertargeting.js): this file used to
// implement the "Stat Functions"/"Combat Functions"/"Target Functions"
// sections directly in the class body (it had grown to ~560 lines). Those
// three sections are now installed onto Character.prototype from sibling
// files via the same installXxx(proto) mixin pattern used elsewhere in this
// codebase (see e.g. mob.js's component wiring) -- external behavior and the
// `character.setTarget(...)`/`character.onDamage(...)`-style call sites
// throughout mob.js/player.js/mobai.js/packets/* are unchanged. Only the
// constructor, "State Functions", and "Misc Functions" sections remain here.
import EntityMoving from '../entitymoving/entitymoving.js';
import Utils from '../../core/utils.js';
import { installCharacterCombat } from './charactercombat.js';
import { installCharacterTargeting } from './charactertargeting.js';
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
        this.idleSpeed = Utils.randomInt(750, 1000);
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
        // EXPLOIT FIX: before forceStop(), which runs an attack queued while
        // walking -- so a player killed on the move still got a hit in.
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

installCharacterCombat(Character.prototype);
installCharacterTargeting(Character.prototype);

export default Character;
