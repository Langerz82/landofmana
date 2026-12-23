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

// Converted from AMD (define) + Class.extend to a native ES6 module/class.
import SkillData from '../data/skilldata.js';
import Character from '../entity/character/character.js';
import { game } from '../context.js';
import uiState from '../uistate.js';
import Types from '../../shared/js/gametypes.js';

class Skill {
    constructor(skillId) {
        this.level = 0;
        this.slots = [];
        this.skillId = skillId;
        this.data = SkillData.Data[skillId];
    }

    getName() {
        return this.data.name; // FIX: constructor sets this.data, not this.skillData; was always undefined
    }
    getLevel() {
        return this.level;
    }
    setLevel(value) {
        this.level = value;
    }

    clear() {}
    add(slot) {
        this.slots.push(slot);
    }
    remove(slot) {
        const index = this.slots.indexOf(slot);
        if (index >= 0) {
            this.slots.splice(index, 1);
        }
    }
}

// How long a cast waits for the server's answer (WC_SKILL_CAST) before the
// skill can be pressed again. It's only there to stop repeat presses from
// spamming the server; the real cooldown starts on the confirmation.
const PENDING_MS = 1000;

class SkillActive extends Skill {
    constructor(skillId) {
        super(skillId); // FIX (conversion): this._super(skillId) -> super(skillId)

        // FIX: was `this.cooltime` (lowercase t) divided by 1000, but execute() reads `this.coolTime` (capital T),
        // which was always undefined, so the cooldown gate never blocked repeated skill use. data.recharge is
        // already stored in ms (see data/skilldata.js), matching how skilldialog.js's Skill class uses it directly
        // against Date.now() diffs, so the /1000 conversion was also wrong for this ms-based comparison.
        this.coolTime = this.data.recharge;
    }

    execute() {
        const self = this;
        const player = game.player;

        if (player.isStunned) return false;

        if (
            Date.now() - this.cooldownTime < this.coolTime ||
            Date.now() < (this.pendingUntil || 0)
        ) {
            return false;
        }

        if (this.data.skillType === 'attack') {
            // Hit-based skill. Pressing it works like the attack button
            // (targets / attacks as normal) with the skill armed; it doesn't
            // execute until the player actually attacks - it's sent with
            // the hit (makePlayerAttack() -> fire() in gameinteractioncombat.js)
            // and its cooldowns start once the server confirms it (confirm()).
            // Returning false keeps the shortcut / skill-window cooldowns
            // from starting on the press.
            player.attackSkill = this;
            game.makePlayerInteractNextTo();
            return false;
        } else if (this.data.skillType === 'target') {
            if (player.hasTarget() && player.target instanceof Character) {
                // FIX: the server drops a CW_SKILL whose target is out of
                // the caster's reach (skillactionhandler.js canReach()), so
                // casting at a far target did nothing yet still started the
                // cooldown here. Arm it like an 'attack' skill instead: walk
                // into range and it's sent with the attack in
                // makePlayerAttack().
                if (!player.canReachTarget()) {
                    player.attackSkill = this;
                    game.makePlayerInteractNextTo();
                    return false;
                }
                if (this.execute_callback) this.execute_callback(self);
                game.client.sendSkill(this.skillId, player.target.id);
            } else {
                game.makePlayerInteractNextTo();
                return false;
            }
        } else if (this.data.skillType === 'self') {
            if (this.execute_callback) this.execute_callback(self);
            game.client.sendSkill(this.skillId, 0);
        }

        // Sent. The cooldown (and the shortcut / skill-window ones) starts
        // when the server confirms the cast -- confirm(), from WC_SKILL_CAST --
        // so a cast the server rejects (dead / out of reach / not attackable
        // target, server-side cooldown) starts none. Returning false keeps the
        // callers from starting the UI cooldowns now.
        this.pendingUntil = Date.now() + PENDING_MS;
        return false;
    }
}

// A hit-based ("attack") skill armed by execute() went out with an attack.
// Like a cast sent by execute(), its cooldown waits for the server's
// confirmation (confirm()).
SkillActive.prototype.fire = function () {
    if (this.execute_callback) this.execute_callback(this);
    this.pendingUntil = Date.now() + PENDING_MS;
};

// The server confirmed our cast (WC_SKILL_CAST with us as the source): the
// skill's cooldown and the shortcut / skill-window cooldowns start now.
SkillActive.prototype.confirm = function () {
    this.pendingUntil = 0;
    this.cooldownTime = Date.now();
    game.player.skillHandler.pushActiveSkill(this);

    const id = this.skillId;
    const shortcuts = (game.shortcuts && game.shortcuts.shortcuts) || [];
    const onBar = shortcuts.some(
        (sc) => sc && sc.type === 2 && sc.shortcutId === id
    );
    // A shortcut slot's cooldownStart() also starts the skill window's
    // cooldown; only start the window's directly when no slot holds it.
    if (onBar) game.shortcuts.cooldownStart(2, id);
    else {
        const page = game.skillDialog && game.skillDialog.page;
        if (page && page.skills && page.skills[id] && page.skills[id].skill)
            page.cooldownStart(id);
    }
};

const SkillFactory = {
    make: function (index) {
        if (index in SkillFactory.Skills) {
            return new SkillFactory.Skills[index](index);
        } else {
            return null;
        }
    }
};

SkillFactory.Skills = {};
for (let i = 0; i < SkillData.Data.length; ++i) {
    SkillFactory.Skills[i] = SkillActive;
}

export default class SkillHandler {
    constructor(game) {
        this.game = game;
        this.skills = [];
        this.jqContainer = $('#skillcontainer');
        this.activeSkills = [];

        const jqSkillsCloseButton = $('#skillsCloseButton');
        jqSkillsCloseButton.click(function () {
            uiState.shortcutData = null;
        });
    }

    getSkill(skillId) {
        return this.skills.In(skillId) ? this.skills[skillId] : null;
    }

    clear() {}

    addAll(skillExps) {
        const sl = skillExps.length; // FIX: missing var, was leaking an implicit global
        for (let i = 0; i < sl; ++i) {
            this.add(i, skillExps[i]);
        }
    }

    execute(skillId) {
        return this.skills[skillId].execute();
    }

    add(skillId, exp) {
        let skill = null;
        if (skillId in this.skills) {
            skill = this.skills[skillId];
        } else {
            skill = SkillFactory.make(skillId);
            if (skill) {
                this.skills[skillId] = skill;
            }
        }
        if (skill) {
            skill.setLevel(Types.getSkillLevel(exp));
        }
    }

    pushActiveSkill(activeSkill) {
        this.activeSkills.push(activeSkill);
    }
}
