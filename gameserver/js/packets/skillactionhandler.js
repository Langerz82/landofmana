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
import Messages from '../net/message.js';

// CW_SKILL: casting a skill.
class SkillActionHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.player = this.ph.player;
        this.world = this.ph.world;
    }

    // Attack skills ("attack": their effect lasts until the next hit) only come
    // with a hit, in CW_ATTACK (combathandler.js). Cast on their own, one could
    // be kept ready for any length of time.
    handleSkillPacket(message) {
        const skill = this.player.skills[parseInt(message[0])];
        if (skill && skill.skillData.skillType === 'attack') return;
        this.handleSkill(message);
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
            // SECURITY: see combathandler.js canAttackTarget() -- dead
            // mobs/players must not be targetable.
            if (target.isDead) return;
            // SECURITY: an enemy skill can't be cast on yourself: the checks
            // below are about the target, and an area one would hit the
            // monsters around you, in reach or not.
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
        if (!skill.isReady()) {
            // Their client shows it as ready if they logged back in (world/leftplayers.js).
            const left = (skill.rechargingUntil || 0) - Date.now();
            if (left > 0)
                p.sendPlayer(
                    new Messages.Notify('CHAT', 'ADMIN_MESSAGE', [
                        skill.skillData.name + ' is ready in ' + Math.ceil(left / 1000) + 's.'
                    ])
                );
            return;
        }

        // The cast itself tells nearby clients about it (WC_SKILL_CAST) and
        // about the effects it put on each entity (WC_SKILLEFFECTS) -- see
        // effecthandler/skilleffect.js apply().
        p.effectHandler.cast(skillId, target, x, y);
    }
}

export default SkillActionHandler;
