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

// Character's health, energy, damage and attackers. Mixed into Character
// (character.js), so players and mobs both have these methods, on their own
// fields.

import Messages from '../../net/message.js';
import Timer from '../../../shared/server/timer.js';
import Utils from '../../../shared/server/serverutils.js';
import Scheduler from '../../core/scheduler.js';

class CharacterCombat {
    getHpMax() {
        return this.stats ? this.stats.hpMax : 0;
    }

    getEpMax() {
        return this.stats ? this.stats.epMax : 0;
    }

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

    setHp(val) {
        val = val == null ? this.getHpMax() : val;
        this.stats.hp = val;
    }

    setEp(val) {
        val = val == null ? this.getEpMax() : val;
        this.stats.ep = val;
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

    hasFullHealth() {
        return this.stats.hp === this.stats.hpMax;
    }

    hasFullEnergy() {
        return this.stats.ep === this.stats.epMax;
    }

    setAttackRange(range) {
        this.attackRange = range;
    }

    modHp(val) {
        const prev = this._modHp(val);
        return typeof game !== 'undefined' ? prev : this.changePoints(prev, 0);
    }

    modEp(val) {
        const prev = this._modEp(val);
        return typeof game !== 'undefined' ? prev : this.changePoints(0, prev);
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

    changePoints(modhp, modep) {
        return new Messages.ChangePoints(this, modhp, modep);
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

    hit(orientation) {
        this.setOrientation(orientation);
        this.stop();
    }

    onDeath(callback) {
        this.death_callback = callback;
    }

    hurt() {
        const self = this;

        this.stopHurting();
        this.sprite = this.hurtSprite;
        this.hurting = Scheduler.schedule(function () {
            self.stopHurting();
        }, 75);
    }

    stopHurting() {
        this.sprite = this.normalSprite;
        // (a safe no-op for a token that has fired or was never set)
        Scheduler.cancel(this.hurting);
        this.hurting = null;
    }

    /**
     * Makes the character attack another character. Same as Character.follow but with an auto-attacking behavior.
     * @see Character.follow
     */
    engage(character) {
        this.attackingMode = true;
        this.setTarget(character);
    }

    disengage() {
        this.attackingMode = false;
        this.removeTarget();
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

    isAttacked() {
        return this.attackers.size !== 0;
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

    /**
     * Marks this character as waiting to attack a target.
     * By sending an "attack" message, the server will later confirm (or not)
     * that this character is allowed to acquire this target.
     *
     * @param {Character} character The target character
     */
    waitToAttack(character) {
        this.unconfirmedTarget = character;
    }

    /**
     * Returns true if this character is currently waiting to attack the target character.
     * @param {Character} character The target character.
     * @returns {Boolean} Whether this character is waiting to attack.
     */
    isWaitingToAttack(character) {
        return this.unconfirmedTarget === character;
    }

    canAttack() {
        return !this.isDead && this.attackCooldown.isOver();
    }

    setAttackRate(rate) {
        this.attackCooldown = new Timer(rate);
    }

    createAttackLink(target) {
        if (this.hasTarget()) {
            this.removeTarget();
        }
        this.setTarget(target);

        target.addAttacker(this);
        this.addAttacker(target);
    }

    followAttack(entity) {
        const spot = this.getClosestSpot(entity, 1, this.attackRange);

        if (spot && spot.x != null && spot.y != null) {
            this.moveTo_(spot.x, spot.y);
            return spot;
        }
        return null;
    }
}

export default CharacterCombat;
