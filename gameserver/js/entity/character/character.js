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

// Something that fights: players, mobs and walking NPCs. Its methods are mixed in
// below: charactercombat.js here, and the same code as in the web client from
// shared/js/entity/character/ (what it starts with and dying, attacking, its target).
import EntityMoving from '../entitymoving.js';
import { mixin } from '../../../shared/js/mixin.js';
import SharedCharacter from '../../../shared/js/entity/character/character.js';
import SharedCharacterCombat from '../../../shared/js/entity/character/charactercombat.js';
import CharacterTargeting from '../../../shared/js/entity/character/charactertargeting.js';
import CharacterCombat from './charactercombat.js';
import { installEffectMods } from './effectstats.js';

class Character extends EntityMoving {
    constructor(id, type, kind, x, y, map) {
        super(id, type, kind, x, y, map);

        this.initCharacter();
        installEffectMods(this);

        // Speeds
        this.setMoveRate(100);

        // Combat
        this.attackers = new Map();
        this.attackingMode = false;
        this.attackCooldown = null; // set by setAttackRate()

        this.activeEffects = [];
        this.effects = {};
        this.invincible = false;
    }

    hasWeapon() {
        return false;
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
}

mixin(
    Character,
    SharedCharacter,
    SharedCharacterCombat,
    CharacterCombat,
    CharacterTargeting
);

export default Character;
