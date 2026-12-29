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

// The character's attack target: setting, clearing and reaching it. Added to Character.prototype by
// character.js.
// The circular import of character.js is safe: Character is only used inside removeTarget(), long
// after both modules have loaded.
import { G_TILESIZE } from '../../constants.js';

export function installCharacterTargeting(proto) {
    /*******************************************************************************
     * BEGIN - Target Functions.
     ******************************************************************************/

    /**
     * Sets this character's attack target. It can only have one target at any time.
     * @param {Character} character The target character.
     */
    proto.setTarget = function (character) {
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
            if (this.settarget_callback) {
                this.settarget_callback(character, true);
            }
        } else {
            console.debug(
                character.id + ' is already the target of ' + this.id
            );
        }
    };

    proto.onSetTarget = function (callback) {
        this.settarget_callback = callback;
    };

    proto.showTarget = function (character) {
        if (this.inspecting !== character && character !== this) {
            this.inspecting = character;
            // Runs whether or not there's a target: this only previews the entity being hovered,
            // and must not set this.target.
            if (this.settarget_callback) {
                this.settarget_callback(character, true);
            }
        }
    };

    /**
     * Hides the hover-preview info shown by showTarget(), without touching
     * this.target -- the counterpart to removeTarget() below, but for
     * this.inspecting instead of this.target. Callers (gamecursor.js's
     * movecursor(), when the mouse hovers off an entity) are responsible for
     * only calling this while there's no real target set, so it never hides
     * the GUI panel out from under an actual (click/attack-set) target.
     */
    proto.hideTarget = function () {
        if (this.inspecting) {
            const id = this.inspecting.id;
            this.inspecting = null;
            if (this.removetarget_callback) {
                this.removetarget_callback(id);
            }
        }
    };

    /**
     * Removes the current attack target.
     */
    proto.removeTarget = function () {
        if (this.target) {
            if (this.removetarget_callback)
                this.removetarget_callback(this.target.id);
            this.target = null;
        }
    };
    proto.onRemoveTarget = function (callback) {
        this.removetarget_callback = callback;
    };

    /**
     * Returns true if this character has a current attack target.
     * @returns {Boolean} Whether this character has a target.
     */
    proto.hasTarget = function () {
        return this.target !== null;
    };

    proto.canReachTarget = function () {
        return this.canReach(this.target);
    };

    proto.canInteract = function (entity) {
        return this.isNextTooEntity(entity) && this.isFacingEntity(entity);
    };

    proto.canReach = function (entity) {
        if (this.attackRange === 1)
            return this.isNextTooEntity(entity) && this.isFacingEntity(entity);

        if (this.attackRange > 1) {
            return this.isWithinDistEntity(
                entity,
                this.attackRange * G_TILESIZE
            );
        }
        return false;
    };

    proto.clearTarget = function () {
        this.target = null;
    };

    /*******************************************************************************
     * END - Target Functions.
     ******************************************************************************/
}
