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

// Character's damage and attackers. Mixed into Character (character.js), so
// players and mobs both have these methods, on their own fields. What the web
// client's characters have too is in shared/js/entity/character/charactercombat.js.

import Messages from '../../net/message.js';
import Utils from '../../../shared/server/serverutils.js';

class CharacterCombat {
    resetHp() {
        const max = this.getHpMax();
        this.stats.hpMax = max;
        const diff = max - this.stats.hp;
        this.stats.hp = max;
        const msg = new Messages.ChangePoints(this, diff, 0);
        this.map.entities.sendNeighbours(this, msg);
    }

    resetEp() {
        const max = this.getEpMax();
        this.stats.epMax = max;
        this.stats.ep = max;
    }

    hasFullHealth() {
        return this.stats.hp === this.stats.hpMax;
    }

    hasFullEnergy() {
        return this.stats.ep === this.stats.epMax;
    }

    modHp(val) {
        this._modHp(val);
    }

    modEp(val) {
        this._modEp(val);
    }

    _modHp(val) {
        const hp = this.stats.hp,
            max = this.stats.hpMax;

        let prev = hp;
        this.stats.hp = Utils.clamp(0, max, hp + val);
        prev -= this.stats.hp;
        return prev;
    }

    _modEp(val) {
        const ep = this.stats.ep,
            max = this.stats.epMax;

        let prev = ep;
        this.stats.ep = Utils.clamp(0, max, ep + val);
        prev -= this.stats.ep;
        return prev;
    }

    onDamage(attacker, hpMod, epMod, crit, effects, isAttack) {
        hpMod = hpMod || 0;
        epMod = epMod || 0;
        crit = crit || 0;
        effects = effects || 0;

        if (this.invincible) return;

        const hpDiff = this._modHp(-hpMod);
        const epDiff = this._modEp(-epMod);

        if (hpMod > 0) this.addAttacker(attacker);

        const msg = new Messages.Damage([
            attacker,
            this,
            -hpDiff,
            -epDiff,
            crit,
            effects,
            isAttack
        ]);
        // Around the one who was hit, not the attacker, who may have left (a
        // poison's caster, say).
        this.map.entities.sendNeighbours(this, msg);
    }

    /**
     * Makes the character attack another character. Same as Character.follow but with an auto-attacking behavior.
     * @see Character.follow
     */
    engage(character) {
        this.attackingMode = true;
        this.setTarget(character);
    }

    /**
     * Returns true if the character is currently attacking.
     */
    isAttacking() {
        return this.attackingMode;
    }

    /**
     * Returns true if this character is currently attacked by a given character.
     * @param {Character} character The attacking character.
     * @returns {Boolean} Whether this is an attacker of this character.
     */
    isAttackedBy(character) {
        return (
            this.attackers.has(character.id) &&
            this.attackers.get(character.id) === character
        );
    }

    /**
     * Registers a character as a current attacker of this one.
     * @param {Character} character The attacking character.
     */
    addAttacker(character) {
        if (!this.isAttackedBy(character)) {
            this.attackers.set(character.id, character);
        }
    }

    /**
     * Unregisters a character as a current attacker of this one.
     * @param {Character} character The attacking character.
     */
    removeAttacker(character) {
        // (mobs on two maps can have the same id: a mob on the map a player came
        // from, dying of their poison, is not the one that attacks them here)
        if (this.isAttackedBy(character)) this.attackers.delete(character.id);
    }

    removeAttackers() {
        this.attackers.clear();
    }

    clearAttackerRefs() {
        const self = this;
        this.forEachAttacker(function (c) {
            c.removeAttacker(self);
        });
    }

    /**
     * Loops through all the characters currently attacking this one.
     * @param {Function} callback Function which must accept one character argument.
     */
    forEachAttacker(callback) {
        for (const attacker of this.attackers.values()) {
            callback(attacker);
        }
    }

    createAttackLink(target) {
        if (this.hasTarget()) {
            this.removeTarget();
        }
        this.setTarget(target);

        target.addAttacker(this);
        this.addAttacker(target);
    }
}

export default CharacterCombat;
