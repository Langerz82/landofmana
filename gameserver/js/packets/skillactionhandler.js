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

import Character from '../entity/character/character.js';

// Split out of packethandler.js -- CW_SKILL (actually casting a skill).
// CW_SHORTCUT used to live here too, but binding a skill/item to a hotbar
// slot doesn't cast anything -- it's a client-preference write, the same
// category as CW_CONFIG (screen width/height, etc.), so it moved to sit
// next to handleConfig() in packethandler.js's core instead. Same
// constructor(packetHandler) convention as the other split-out handlers.
class SkillActionHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.player = this.ph.player;
        this.world = this.ph.world;
    }

    handleSkill(message) {
        const skillId = parseInt(message[0]),
            targetId = parseInt(message[1]),
            x = parseInt(message[2]),
            y = parseInt(message[3]),
            p = this.player;

        if (p.isDead || p.freeze) return; // freeze: stunned

        if (skillId < 0 || skillId >= p.skills.length) return;

        const skill = p.skills[skillId];

        // ADMIN: admins can't attack, so only self-targeted skills (buffs,
        // heals) are allowed -- this also blocks untargeted AoE attacks.
        if (
            p.isAdmin &&
            !(skill && skill.skillData && skill.skillData.targetType === 'self')
        )
            return;

        // An attack skill cancels a harvest; self skills (buffs, heals) don't.
        if (
            !(skill && skill.skillData && skill.skillData.targetType === 'self')
        )
            p.harvest.cancel();

        // Perform the skill.
        let target;
        if (targetId) {
            target = p.map.entities.getEntityById(targetId);
            if (!target) return;
            if (!(target instanceof Character)) return;
            // EXPLOIT FIX: see combathandler.js canAttackTarget() -- dead
            // mobs/players must not be targetable.
            if (target.isDead) return;
            // EXPLOIT FIX: casting an enemy skill on yourself skipped every
            // check below, and an area one still hit the monsters around you,
            // in reach or not.
            if (
                target === p &&
                String(skill && skill.skillData && skill.skillData.targetType).startsWith('enemy')
            )
                return;

            if (!p.canReach(target)) return;

            if (
                target !== p &&
                !this.ph.combatHandler.canAttackTarget(p, target)
            )
                return;
        }

        if (!target && skill.skillData && skill.skillData.targetType !== 'self')
            return;

        // Make sure the skill is ready.
        if (!skill.isReady()) return;

        // The cast itself tells nearby clients about it (WC_SKILL_CAST) and
        // about the effects it put on each entity (WC_SKILLEFFECTS) -- see
        // effecthandler/skilleffect.js apply(). (The old handleSkillEffects()
        // here read a never-filled `entity.effects`, so it always sent empty
        // lists, and only to the caster.)
        p.effectHandler.cast(skillId, target, x, y);
    }
}

export default SkillActionHandler;
