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

import Player from '../player/player.js';
import Timer from '../../../shared/server/timer.js';
import { mobState, G_DEBUG } from '../../core/constants.js';
import { effectTotal } from '../character/effectstats.js';

// Split out of entity/mob.js -- hate-list tracking and the aggro decision
// it feeds (who a mob is currently mad at, and picking/attacking its most-
// hated target) was one of the largest self-contained clusters directly on
// the Mob class body. Same constructor(entity) convention as the other
// entity/components/*.js files. A few of these methods reach across into
// the respawn/spawn-lifecycle and AI-state clusters (forgetPlayer ->
// returnToSpawn, handleMobHate/aggroPlayer -> setAiState) -- those go
// through entity.X(...) (Mob's own thin delegates), same as any other
// cross-component call in this codebase, rather than importing those
// components directly.
class MobAggro {
    constructor(entity) {
        this.entity = entity;
    }

    hates(target) {
        const entity = this.entity;
        return entity.hatelist.some(function (obj) {
            return obj.entity === target;
        });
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

    forgetPlayer(playerId) {
        const entity = this.entity;
        entity.hatelist = entity.hatelist.filter(function (obj) {
            return obj.entity.id !== playerId;
        });

        if (entity.hatelist.length === 0 /*|| this.tankerlist === 0*/) {
            entity.returnToSpawn();
        }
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
        if (tEntity && tEntity instanceof Player) {
            entity.increaseHateFor(tEntity, hatePoints);

            if (entity.stats.hp > 0) {
                const hEntity = entity.getMostHated();
                if (hEntity) entity.createAttackLink(hEntity);
            }
        }
    }

    aggroPlayer(player, dmg) {
        const entity = this.entity;
        // ADMIN: admins can't be aggroed.
        if (!player || player.isAdmin) return;
        dmg = dmg || 1;

        entity.resetAggro(0);
        entity.attackingMode = true;
        entity.handleMobHate(player, 1);
        entity.setAiState(mobState.AGGRO);
        entity.freeze = effectTotal(entity, 'freeze') > 0;
    }
}

export default MobAggro;
