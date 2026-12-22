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

import { effectTotal } from '../entity/character/effectstats.js';

// Extracted from effecthandler.js: EffectType, the per-skill effect
// definition (one instance shared by every cast of a given skill -- see
// SkillData.Skills' construction in data/skilldata.js). Behavior unchanged.

// @entity Object reference to the owner of the effect.
// @isTarget false Self, true Target.
// @phase 0 start, 1 end, 2 interval, 3 beforehit, 4 onhit, 5 afterhit.
// @stat
// @modValue Value applied at skill level 1.
// @modValuePL Value added for each level above 1 (optional). Total at level L:
//   modValue + modValuePL * (L - 1). If omitted it defaults to modValue, which
//   gives the old "modValue * level" behaviour. If both are between -1 and 1
//   (exclusive) the total is a % of the stat instead of a flat amount.

export class EffectType {
    constructor(isTarget, phase, stat, modValue, modValuePL) {
        this.entity = null;
        this.isTarget = isTarget;
        this.phase = phase;
        this.stat = stat;
        this.modValue = parseFloat(modValue) || 0;
        this.modValuePL =
            modValuePL === undefined || modValuePL === null
                ? this.modValue
                : parseFloat(modValuePL) || 0;
        this.active = false;
    }

    apply(skillEffect, target, phase, object) {
        if (target.isDead && phase !== 'end') return;

        if (this.phase != phase) return;

        let val1 = 0,
            val2 = 0,
            statmax = 0;
        let runModDiff = true;
        switch (this.stat) {
            case 'hp':
                val1 = target.stats.hp;
                statmax = val2 = target.stats.hpMax;
                break;
            case 'ep':
                val1 = target.stats.ep;
                statmax = val2 = target.stats.epMax;
                break;
            // Percentages are of the stat itself (stats.attack, without
            // stats.mod), so two % buffs don't compound off each other.
            case 'attack':
                val2 = val1 = target.stats.attack;
                break;
            case 'defense':
                val2 = val1 = target.stats.defense;
                break;
            case 'slow':
                statmax = 0;
                val2 = val1 =
                    target.baseMoveSpeed !== undefined
                        ? target.baseMoveSpeed
                        : target.moveSpeed;
                break;
            case 'damage':
                val1 = val2 = (object && object.damage) || 0;
                break;
            case 'lifesteal':
                // % of the hit's damage (object.damage, passed in on the
                // 'onhit' phase from combathandler.js) is returned to the
                // target as HP. statmax 0 = no cap from the damage itself.
                val1 = val2 = (object && object.damage) || 0;
                statmax = 0;
                break;
            default:
                runModDiff = false;
                break;
        }

        if (runModDiff)
            this.diff = this.getModDiff(skillEffect, val1, val2, statmax);

        switch (this.stat) {
            case 'hp':
                if (this.diff < 0)
                    target.onDamage(
                        skillEffect.source,
                        -this.diff,
                        0,
                        false,
                        0
                    );
                else target.modHp(this.diff);
                break;
            case 'ep':
                target.modEp(this.diff);
                break;
            case 'lifesteal':
                if (phase !== 'end' && this.diff > 0) target.modHp(this.diff);
                break;
            case 'attack':
                this.applyStacking(skillEffect, target, 'attack');
                break;
            case 'defense':
                this.applyStacking(skillEffect, target, 'defense');
                break;
            case 'damage':
                this.applyStacking(skillEffect, target, 'damage');
                break;
            case 'freeze':
                this.applyFreezeStacking(skillEffect, target);
                break;
            case 'slow':
                this.applyMoveSpeedStacking(skillEffect, target);
                break;
        }
        return;
    }

    // attack / defense / damage: record what this cast applies to the
    // target on the cast itself (SkillEffect.setApplied()). stats.mod.attack
    // etc. are summed from those (entity/character/effectstats.js), so
    // there's no running mod total -- each cast's value simply stops counting
    // when it ends on the target, and a recast of the same skill replaces
    // the earlier one (SkillEffect.attach()) instead of stacking.
    applyStacking(skillEffect, target, stat) {
        skillEffect.setApplied(
            target,
            stat,
            this.phase === 'end' ? 0 : this.diff
        );
    }

    // slow: same per-cast record, then moveSpeed is set from the target's
    // never-modified base speed plus every active slow, through
    // setMoveRate() (keeps walkSpeed / tick -- movevalidator.js's speed
    // check -- in sync).
    applyMoveSpeedStacking(skillEffect, target) {
        if (target.baseMoveSpeed === undefined)
            target.baseMoveSpeed = target.moveSpeed;
        skillEffect.setApplied(
            target,
            'slow',
            this.phase === 'end' ? 0 : this.diff
        );
        target.setMoveRate(target.baseMoveSpeed + effectTotal(target, 'slow'));
    }

    // freeze: this cast holds the target frozen until its end; the target
    // stays frozen while any active effect still holds it (one stun ending
    // can't cut another one short).
    applyFreezeStacking(skillEffect, target) {
        skillEffect.setApplied(target, 'freeze', this.phase === 'end' ? 0 : 1);
        const wasFrozen = target.freeze;
        target.freeze = effectTotal(target, 'freeze') > 0;
        // EXPLOIT FIX: a stunned player's client could simply carry on. Stop
        // them where the server has them; packets/ refuses the rest until it
        // ends, when their movement is timed from that moment on.
        if (target.setMoveAnchor && target.freeze !== wasFrozen && !target.isDead) {
            if (target.freeze) {
                target.harvest.cancel();
                target.resetMove(target.x, target.y);
            } else target.setMoveAnchor(target.x, target.y);
        }
    }

    getModDiff(skillEffect, stat, statmod, statmax) {
        const extraLevels = Math.max(0, (Number(skillEffect.level) || 1) - 1);
        let diff = this.modValue + this.modValuePL * extraLevels;
        const isPercent =
            Math.abs(this.modValue) < 1 && Math.abs(this.modValuePL) < 1;
        if (isPercent) {
            if (statmax > 0) diff = Math.round(diff * statmax);
            else diff = Math.round(diff * stat);
        } else {
            diff = Math.round(diff);
        }

        if (stat === 0) return diff;

        if (diff > 0) {
            if (statmax > 0) {
                if (stat + diff > statmax) diff = statmax - stat;
            }
        } else if (diff < 0) {
            if (stat + diff < 0) diff = -stat;
        }
        return diff;
    }
}
