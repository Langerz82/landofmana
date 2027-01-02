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

import Timer from '../../../shared/js/timer.js';
import { Types } from '../../core/common.js';
import { mobState, G_DEBUG } from '../../core/constants.js';
import { effectTotal } from '../character/effectstats.js';

// How much more hated than its target someone must be for a mob to turn to them, so
// that it doesn't run back and forth between two who do about the same damage.
const SWITCH_FACTOR = 1.1;

// Who a mob hates and goes after (mob.aggro): whoever has done it the most damage.
class MobAggro {
    constructor(entity) {
        this.entity = entity;
    }

    increaseHateFor(target, points) {
        const entity = this.entity;
        const existing = entity.hatelist.find(function (obj) {
            return obj.entity === target;
        });
        if (existing) {
            existing.hate += points;
        } else {
            entity.hatelist.push({ entity: target, hate: points });
        }

        if (entity.returnTimeout) {
            // Prevent the mob from returning to its spawning position
            // since it has aggroed a new player
            clearTimeout(entity.returnTimeout);
            entity.returnTimeout = null;
        }
    }

    // The damage a player has done it, plus a little for coming near or hitting at
    // all. 0 for one it can't go after: dead, an admin, still loading the map, or not on
    // it any more.
    hateOf(player) {
        const entity = this.entity;
        const obj = entity.hatelist.find((o) => o.entity === player);
        if (!obj || player.isDead || player.isAdmin || player.isLoadingMap()) return 0;
        if (entity.map.entities.getEntityById(player.id) !== player) return 0;
        return obj.hate + (entity.damageCount[player.id] || 0);
    }

    getMostHated() {
        let best = null;
        let most = 0;
        for (const { entity } of this.entity.hatelist) {
            const hate = this.hateOf(entity);
            if (hate > most) {
                best = entity;
                most = hate;
            }
        }
        return best;
    }

    // Goes after the most hated, or stays with its target if that is a close call.
    pickTarget() {
        const { target } = this.entity;
        const best = this.getMostHated();
        if (!best) return;
        const stay = target && this.hateOf(best) <= this.hateOf(target) * SWITCH_FACTOR;
        this.entity.createAttackLink(stay ? target : best);
    }

    forgetEveryone() {
        const entity = this.entity;
        entity.hatelist = [];
        entity.damageCount = {};
        entity.dealtCount = {};
        entity.clearAttackerRefs();
        entity.removeAttackers();
    }

    setAggroRate(duration) {
        this.entity.aggroCooldown = new Timer(duration);
    }

    canAggro() {
        return this.entity.aggroCooldown.tryUse();
    }

    resetAggro(time) {
        this.entity.aggroCooldown.lastTime = time;
    }

    handleMobHate(tEntity, hatePoints) {
        const entity = this.entity;
        if (G_DEBUG) console.info('handleMobHate');
        // ADMIN: mobs never build hate toward (and so never target) an admin.
        if (tEntity && tEntity.isAdmin) return;
        if (tEntity && tEntity.type === Types.EntityTypes.PLAYER) {
            this.increaseHateFor(tEntity, hatePoints);

            if (entity.stats.hp > 0) this.pickTarget();
        }
    }

    // Hurt by someone while it is after nobody: goes after them, if they are still
    // there to go after (poison works on after its caster has died or left).
    wakeBy(player) {
        if (player.type !== Types.EntityTypes.PLAYER || player.isDead) return;
        if (this.entity.map.entities.getEntityById(player.id) !== player) return;
        this.aggroPlayer(player);
    }

    aggroPlayer(player) {
        const entity = this.entity;
        // ADMIN: admins can't be aggroed. Nor can a player who is still loading the map.
        if (!player || player.isAdmin || player.isLoadingMap()) return;

        this.resetAggro(0);
        entity.attackingMode = true;
        this.handleMobHate(player, 1);
        entity.aiHandler.setAiState(mobState.AGGRO);
        entity.freeze = effectTotal(entity, 'freeze') > 0;
    }
}

export default MobAggro;
