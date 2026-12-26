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

// Character's attack target: setting and dropping it, whether it can be
// reached. Mixed into Character (character.js).

import { G_TILESIZE } from '../../core/constants.js';

class CharacterTargeting {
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
        } else {
            console.debug(
                character.id + ' is already the target of ' + this.id
            );
        }
    }

    showTarget(character) {
        if (this.inspecting !== character && character !== this) {
            this.inspecting = character;
        }
    }

    /**
     * Removes the current attack target.
     */
    removeTarget() {
        if (this.target) {
            // (only characters keep a list of their attackers)
            if (this.target.removeAttacker) this.target.removeAttacker(this);
            this.target = null;
        }
    }

    /**
     * Returns true if this character has a current attack target.
     * @returns {Boolean} Whether this character has a target.
     */
    hasTarget() {
        return this.target !== null;
    }

    canReachTarget() {
        return this.canReach(this.target);
    }

    canInteract(entity) {
        return this.isNextTooEntity(entity) && this.isFacingEntity(entity);
    }

    canReach(entity) {
        if (this.attackRange === 1)
            return this.isNextTooEntity(entity) && this.isFacingEntity(entity);

        if (this.attackRange > 1) {
            return this.isWithinDistEntity(
                entity,
                this.attackRange * G_TILESIZE
            );
        }
        return false;
    }

    clearTarget() {
        this.target = null;
    }
}

export default CharacterTargeting;
