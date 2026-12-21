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

import Messages from '../net/message.js';
import Timer from '../../shared/server/timer.js';
import { Types } from '../core/common.js';
import SkillData from '../data/skilldata.js';
import { G_DEBUG } from '../core/constants.js';

class SkillHandler {
    constructor(player) {
        player.skills = [];
        this.player = player;
        this.skills = this.player.skills;
    }
    clear() {}

    setSkills(player, skills) {
        for (let i = 0; i < skills.length; ++i) {
            const skill = new Skill(player, i, skills[i]);
            player.skills[i] = skill;
        }
    }

    setSkill(index, exp) {
        const skill = this.player.skills[index];
        skill.skillXP = exp;
        skill.skillLevel = Types.getSkillLevel(exp);
    }

    setXPs() {
        const skillXPs = [];
        for (let i = 0; i < this.skills.length; ++i) {
            const skill = this.skills[i];
            const xp = parseInt(skill.tempXP, 10);
            if (xp > 0) {
                skill.xp(xp);
                skillXPs.push(i, skill.skillXP);
                skill.tempXP = 0;
            }
        }
        if (skillXPs.length > 0)
            this.player.sendPlayer(new Messages.SkillXP(skillXPs));
    }
}

class Skill {
    constructor(player, skillIndex, skillXP) {
        this.player = player;
        if (G_DEBUG) console.info('skillIndex:' + skillIndex);
        this.skillData = SkillData.Skills[skillIndex];
        this.skillIndex = skillIndex;
        this.skillLevel = Types.getSkillLevel(skillXP);
        this.skillXP = parseInt(skillXP, 10);
        this.tempXP = 0;

        if (this.skillData.recharge > 0) {
            this.skillCooldown = new Timer(this.skillData.recharge);
            this.skillCooldown.lastTime = 0;
        }
    }

    getSkill() {
        return this.skillData;
    }

    isReady() {
        return !this.skillCooldown || this.skillCooldown.isOver();
    }

    xp(amount) {
        if (amount === 0) return;

        if (G_DEBUG) console.info('amount=' + amount);
        this.skillXP += parseInt(amount, 10);
        const skillLevel = Types.getSkillLevel(this.skillXP, this.skillLevel);
        if (skillLevel !== this.skillLevel) {
            this.skillLevel = skillLevel;
            for (const skillEffect of this.player.effectHandler.skillEffects) {
                if (skillEffect.skillId === this.skillIndex)
                    skillEffect.level = skillLevel;
            }
            this.player.sendPlayer(
                new Messages.SkillLoad(this.skillIndex, this.skillXP)
            );
        }
    }
}

export { Skill };
export default SkillHandler;
