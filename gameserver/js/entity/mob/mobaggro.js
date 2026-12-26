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

import Timer from '../../../shared/server/timer.js';
import { Types } from '../../core/common.js';
import { mobState, G_DEBUG } from '../../core/constants.js';
import { effectTotal } from '../character/effectstats.js';

// Who a mob hates and goes after (mob.aggro).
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

    getMostHated() {
        const entity = this.entity;
        let best = null;
        for (const obj of entity.hatelist) {
            if (!best || obj.hate > best.hate) best = obj;
        }
        return best ? best.entity : null;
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
        return this.entity.aggroCooldown.isOver();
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

            if (entity.stats.hp > 0) {
                const hEntity = this.getMostHated();
                if (hEntity) entity.createAttackLink(hEntity);
            }
        }
    }

    aggroPlayer(player, dmg) {
        const entity = this.entity;
        // ADMIN: admins can't be aggroed.
        if (!player || player.isAdmin) return;
        dmg = dmg || 1;

        this.resetAggro(0);
        entity.attackingMode = true;
        this.handleMobHate(player, 1);
        entity.aiHandler.setAiState(mobState.AGGRO);
        entity.freeze = effectTotal(entity, 'freeze') > 0;
    }
}

export default MobAggro;
