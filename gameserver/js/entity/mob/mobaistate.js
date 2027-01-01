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
import { mobState, G_TILESIZE } from '../../core/constants.js';

// A roam whose path is more than this many times its distance is called off.
const MAX_ROAM_DETOUR = 2;

// A mob's AI state and move cooldown (mob.aiHandler), as mobai.js, the loop that
// runs all of a map's mobs, uses them. The state itself is the field
// mob.aiState; read it there, change it with setAiState().
class MobAIState {
    constructor(entity) {
        this.entity = entity;
    }

    setMoveAI(duration) {
        this.entity.moveAICooldown = new Timer(duration);
    }

    canMoveAI() {
        return this.entity.moveAICooldown.tryUse();
    }

    setAiState(state) {
        this.entity.aiState = state;
    }

    // dist: how far away (tiles) the spot was picked, see MobAI.Roaming().
    goRoam(pos, dist) {
        const entity = this.entity;
        entity.roamArea = entity.area || null;
        try {
            entity.go(pos.x, pos.y);
        } finally {
            entity.roamArea = null;
        }

        // Too long a way around. Before the new state and home below are set: the
        // stop clears the path, so the mob stays idle and keeps its old home.
        if (
            entity.path &&
            entity.map.entities.pathfinder.getPathDistance(entity.path) >
                MAX_ROAM_DETOUR * (dist * G_TILESIZE)
        )
            entity.forceStop();

        if (entity.path) {
            this.setAiState(mobState.ROAMING);
            entity.spawnX = pos.x;
            entity.spawnY = pos.y;
        }
    }

    canRoam() {
        const entity = this.entity;
        return (
            !entity.hasTarget() &&
            !entity.isDead &&
            !entity.isMoving() &&
            entity.aiState === mobState.IDLE
        );
    }
}

export default MobAIState;
