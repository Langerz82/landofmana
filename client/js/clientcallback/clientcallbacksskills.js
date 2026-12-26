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

// Mixin extracted from clientcallbacks.js: Skill load/XP/effects callbacks.
// Applied onto ClientCallbacks.prototype via install*(...) call in clientcallbacks.js; not a standalone class.
import { game } from '../context.js';
import Types from '../../shared/js/gametypes.js';

export function installClientCallbacksSkills(proto) {
    proto.onSkillLoad = function (datas) {
        const skillIndex = Number(datas[0]);
        const skillExp = Number(datas[1]);

        // FIX: missing var - was an implicit global
        const skillLevel = Types.getSkillLevel(skillExp);
        // FIX: was game.player.skillHandler.setSkill(), which doesn't exist
        // (SkillHandler has add(); Player.setSkill() calls it) -- it threw.
        game.player.setSkill(skillIndex, skillExp);
        // FIX: `game.skillsDialog` does not exist (game.js only sets up `game.skillDialog`,
        // see clientcallbacksplayerstate.js's onPlayer using `game.skillDialog.page.setSkills`)
        // -- this threw "Cannot read properties of undefined" on every WC_SKILLLOAD packet.
        game.skillDialog.page.setSkill(skillIndex, skillLevel);
    };

    proto.onSkillXP = function (data) {
        const skillCount = Number(data.shift());

        if (skillCount === 0) return;

        const sh = game.player.skillHandler;
        for (let i = 0; i < skillCount; ++i) {
            const index = Number(data[i * 2]);
            const before = sh.skills[index] ? sh.skills[index].getLevel() : Types.getSkillLevel(0);
            // FIX: was sh.setSkill(), which doesn't exist -- it threw.
            game.player.setSkill(index, Number(data[i * 2 + 1]));
            const skill = sh.skills[index];
            const after = skill ? skill.getLevel() : 0;
            // A skill levelled up: text over the player and an alert with the
            // skill's icon, as the Godot client does (skill_callbacks.gd on_skill_xp).
            if (skill && after > before && this.levelAlarm) {
                const name = (skill.data && skill.data.name) || 'Skill';
                this.levelInfo('lsu' + game.player.id + '_' + index + '_' + after, name + ' Level ' + after, 3500, 'minorLevelUp');
                const off = skill.data && skill.data.iconOffset;
                const icon = off
                    ? { url: 'img/3/misc/skillicons.png', x: off[0] * 72, y: off[1] * 72, size: 72, sheetW: 1080, sheetH: 1008 }
                    : null;
                this.levelAlarm(name + ' skill level ' + after, icon);
            }
        }
    };

    // [entityId, skillId, remainingMs, ...]: the timed skill effects now on
    // an entity (icons, tint, aura particles, stun) -- renderer/skillfx.js.
    proto.onSkillEffects = function (data) {
        if (game.renderer && game.renderer.skillFx)
            game.renderer.skillFx.onEffects(data);
    };

    // [sourceId, skillId, targetId, ...]: a skill was cast; particle burst on
    // each target.
    proto.onSkillCast = function (data) {
        // Our own cast went through: its cooldown starts now (skillhandler.js
        // confirm()); a rejected cast never gets here.
        if (game.player && Number(data[0]) === game.player.id) {
            const skill =
                game.player.skillHandler &&
                game.player.skillHandler.skills[Number(data[1])];
            if (skill && skill.confirm) skill.confirm();
        }
        if (game.renderer && game.renderer.skillFx)
            game.renderer.skillFx.onCast(data);
    };
}
