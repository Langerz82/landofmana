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

// Something that fights: players, mobs and walking NPCs. Most of it is the same code
// as on the gameserver, in shared/js/entity/character/:
//   character.js           what it starts with, and dying
//   charactercombat.js     health and attacking
//   charactertargeting.js  its target
import EntityMoving from '../entitymoving.js';
import { mixin } from '../../../shared/js/mixin.js';
import SharedCharacter from '../../../shared/js/entity/character/character.js';
import CharacterCombat from '../../../shared/js/entity/character/charactercombat.js';
import CharacterTargeting from '../../../shared/js/entity/character/charactertargeting.js';

export default class Character extends EntityMoving {
    constructor(id, type, mapIndex, kind) {
        super(id, type, mapIndex, kind);
        this.initCharacter();

        // Speeds
        this.atkSpeed = 64;
        this.setAttackRate(64);

        // Modes
        this.isDying = false;
        this.inspecting = null;
        this.isStunned = false;
    }

    // ?? and not ||: an explicit 0 must not become the maximum.
    setHp(val) {
        this.stats.hp = val ?? this.getHpMax();
    }

    // Its death (die()) has been played.
    dead() {
        this.isDead = true;
        this.isDying = false;
        this.forceStop();
        this.freeze = true;
    }

    forceStop() {
        this._forceStop();
        if (!this.isDying && !this.isDead && !this.hasAnimation('atk'))
            this.idle();
    }
}

mixin(Character, SharedCharacter, CharacterCombat, CharacterTargeting);
