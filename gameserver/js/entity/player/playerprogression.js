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

import Messages from '../../message.js';
import { Types } from '../../common.js';
import Utils from '../../utils.js';
import Tutorial from '../../tutorial.js';
import { PlayerEvent } from '../../world/taskhandler.js';

// ms after the level-up before the stat points tutorial alert.
const STATS_TIP_DELAY = 2000;

// Split out of entity/player.js -- leveling/XP was one of the largest
// self-contained clusters directly on the Player class body (base/attack/
// defense/weapon exp, level-up, and the party-proximity exp bonus). None of
// it is called externally except through Player's own thin delegates (see
// player.js), so this follows the same constructor(entity) convention as
// the other entity/components/*.js files.
class PlayerProgression {
    constructor(entity) {
        this.entity = entity;
    }

    getState() {
        const entity = this.entity;
        const basestate = entity._getBaseState();
        const sprite1 = entity.getSprite(0),
            sprite2 = entity.getSprite(1);

        const state = [
            entity.level,
            entity.stats.hp,
            entity.stats.hpMax,
            0,
            sprite1,
            sprite2,
            0,
            0
        ];

        return basestate.concat(state);
    }

    getLevel() {
        return Types.getLevel(this.entity.stats.exp.base);
    }

    getAttackLevel() {
        return Types.getAttackLevel(this.entity.stats.exp.attack);
    }

    getDefenseLevel() {
        return Types.getDefenseLevel(this.entity.stats.exp.defense);
    }

    incExp(gotexp) {
        const entity = this.entity;
        let incExp = parseInt(gotexp);

        incExp = Math.ceil(incExp * this.getExpBonus());

        const prevLvl = this.getLevel();
        entity.stats.exp.base =
            parseInt(entity.stats.exp.base) + parseInt(incExp);
        const lvl = this.getLevel();
        entity.sendPlayer(
            new Messages.Stat('exp.base', entity.stats.exp.base, incExp)
        );

        entity.level = Types.getLevel(entity.stats.exp.base);
        if (prevLvl !== lvl) {
            this.levelUp(prevLvl);
        }

        return incExp;
    }

    incAttackExp(gotexp) {
        const entity = this.entity;
        let incExp = parseInt(gotexp);

        incExp = Math.ceil(incExp * this.getExpBonus() * 0.25);

        const prevLvl = this.getAttackLevel();
        entity.stats.exp.attack =
            parseInt(entity.stats.exp.attack) + parseInt(incExp);
        const lvl = this.getAttackLevel();
        if (prevLvl !== lvl) {
            entity.sendPlayer(
                new Messages.LevelUp('attack', lvl, entity.stats.exp.attack)
            );
        }
        return incExp;
    }

    incDefenseExp(gotexp) {
        const entity = this.entity;
        let incExp = parseInt(gotexp);

        incExp = Math.ceil(incExp * this.getExpBonus());

        const prevLvl = this.getDefenseLevel();
        entity.stats.exp.defense =
            parseInt(entity.stats.exp.defense) + parseInt(incExp);
        const lvl = this.getDefenseLevel();
        if (prevLvl !== lvl) {
            entity.sendPlayer(
                new Messages.LevelUp('defense', lvl, entity.stats.exp.defense)
            );
        }
        return incExp;
    }

    incWeaponExp(gotexp) {
        const entity = this.entity;
        let incExp = parseInt(gotexp);

        incExp = Math.ceil(incExp * this.getExpBonus() * 0.25);

        const type = entity.items.getWeaponType();
        if (!entity.stats.exp.hasOwnProperty(type)) return null;

        let xp = parseInt(entity.stats.exp[type]);
        const plvl = Types.getWeaponLevel(xp);
        xp = xp + incExp;
        const clvl = Types.getWeaponLevel(xp);
        entity.stats.exp[type] = xp;
        if (plvl !== clvl) {
            entity.sendPlayer(new Messages.LevelUp(type, clvl, xp));
        }
        return incExp;
    }

    // FIX: this had no upper bound -- each same-party member standing in
    // screen range added another flat +0.15, and partymanager.js enforces no
    // max party size at all, so the multiplier grew without limit for a
    // large enough group standing together (trivially farmable with extra
    // accounts). Clamped to a max of 2x (a "full" ~6-7 member party's worth
    // of bonus, 0.15 * 7 = 1.05 on top of the base 1) so grouping past that
    // stops paying off further instead of scaling exp gain arbitrarily. This
    // cap is a reasonable default, not a value pulled from any documented
    // design intent elsewhere in this codebase -- tune it if the intended
    // "full party" bonus is meant to be higher or lower.
    getExpBonus() {
        const entity = this.entity;
        const self = entity;
        let bonus = 1;
        if (entity.party) {
            entity.party.forEachPlayer(function (player) {
                if (self.isInScreen([player.x, player.y])) {
                    bonus += 0.15;
                }
            });
        }
        return Utils.clamp(1, 2, bonus);
    }

    levelUp(prevLevel) {
        const entity = this.entity;
        // Below Types.STAT_POINTS_LEVEL the stats are assigned automatically;
        // from it on, each level gives free points for the player to assign
        // (gametypes.js). Loops over the level REACHED, so the totals match
        // playerpersistence.js's check -- it used to loop over the level
        // left, which auto-assigned 10 points on reaching level 10 where the
        // check expected 5 free, so level-10 characters got reset on login.
        for (let lvl = prevLevel + 1; lvl <= entity.level; ++lvl) {
            if (lvl < Types.STAT_POINTS_LEVEL) {
                entity.stats.attack += 2;
                entity.stats.defense += 2;
                entity.stats.health += 2;
                entity.stats.energy += 2;
                entity.stats.luck += 2;
            } else {
                entity.stats.free += Types.statPointsForLevelUp(lvl);
            }
        }
        entity.setHpMax();
        entity.setEpMax();
        entity.sendPlayer(new Messages.StatInfo(entity));
        entity.resetBars();
        entity.sendPlayer(new Messages.ChangePoints(entity, 0, 0));
        entity.sendPlayer(
            new Messages.LevelUp('base', entity.level, entity.stats.exp.base)
        );

        // Level-up event for quests (Guide Aria's repeatable "Growing
        // Stronger"), daily tasks and achievements -- world/taskhandler.js.
        if (entity.world && entity.world.taskHandler) {
            entity.world.taskHandler.processEvent(
                entity,
                PlayerEvent(
                    Types.EventType.LEVELUP,
                    { level: entity.level, prevLevel: prevLevel },
                    entity.level - prevLevel
                )
            );
        }

        // First time reaching the stat-points level: tutorial alert telling
        // the player how to spend them (shown a moment after the level-up
        // so it isn't buried under it).
        if (
            prevLevel < Types.STAT_POINTS_LEVEL &&
            entity.level >= Types.STAT_POINTS_LEVEL
        ) {
            setTimeout(
                () => Tutorial.sendTip(entity, 'TUTORIAL_STATS'),
                STATS_TIP_DELAY
            );
        }
    }

    getXP() {
        return 20 * this.entity.level;
    }
}

export default PlayerProgression;
