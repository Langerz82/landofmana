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

// A character's attack target: setting, dropping and reaching it. Mixed into
// Character on both sides.
import { G_TILESIZE } from '../../constants.js';
import { IS_SERVER } from '../../serverflag.js';

export default class CharacterTargeting {
    /**
     * Sets this character's attack target. It can only have one target at any time.
     * @param {Character} character The target character.
     */
    setTarget(character) {
        if (character === null || character.isDying || character.isDead) {
            this.removeTarget();
            return;
        }
        if (this.target !== character) {
            // If it's not already set as the target
            if (this.hasTarget()) {
                this.removeTarget(); // Cleanly remove the previous one
            }
            this.target = character;
            if (!IS_SERVER && this.settarget_callback) {
                this.settarget_callback(character, true);
            }
        } else {
            console.debug(
                character.id + ' is already the target of ' + this.id
            );
        }
    }

    /**
     * Removes the current attack target.
     */
    removeTarget() {
        if (!this.target) return;

        if (IS_SERVER) {
            // (only characters keep a list of their attackers)
            if (this.target.removeAttacker) this.target.removeAttacker(this);
        } else if (this.removetarget_callback) {
            this.removetarget_callback(this.target.id);
        }
        this.target = null;
    }

    clearTarget() {
        this.target = null;
    }

    /**
     * Returns true if this character has a current attack target.
     * @returns {Boolean} Whether this character has a target.
     */
    hasTarget() {
        return this.target !== null;
    }

    canReach(entity) {
        if (this.attackRange === 1)
            return this.isNextTooEntity(entity) && this.isFacingEntity(entity);

        if (this.attackRange > 1) {
            return (
                this.isWithinDistEntity(entity, this.attackRange * G_TILESIZE) &&
                this.hasClearShot(this.x, this.y, entity.x, entity.y)
            );
        }
        return false;
    }

    canReachTarget() {
        return this.canReach(this.target);
    }

    canInteract(entity) {
        return this.isNextTooEntity(entity) && this.isFacingEntity(entity);
    }

    // ---- The target shown on screen: only the web client uses these

    onSetTarget(callback) {
        this.settarget_callback = callback;
    }

    onRemoveTarget(callback) {
        this.removetarget_callback = callback;
    }

    showTarget(character) {
        if (this.inspecting !== character && character !== this) {
            this.inspecting = character;
            // Runs whether or not there's a target: this only previews the entity being hovered,
            // and must not set this.target.
            if (this.settarget_callback) {
                this.settarget_callback(character, true);
            }
        }
    }

    /**
     * Hides the hover-preview info shown by showTarget(), without touching
     * this.target -- the counterpart to removeTarget(), but for
     * this.inspecting instead of this.target. Callers (gamecursor.js's
     * movecursor(), when the mouse hovers off an entity) are responsible for
     * only calling this while there's no real target set, so it never hides
     * the GUI panel out from under an actual (click/attack-set) target.
     */
    hideTarget() {
        if (this.inspecting) {
            const id = this.inspecting.id;
            this.inspecting = null;
            if (this.removetarget_callback) {
                this.removetarget_callback(id);
            }
        }
    }
}
