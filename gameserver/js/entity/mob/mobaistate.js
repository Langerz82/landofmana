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
import { mobState } from '../../constants.js';

// Split out of entity/mob.js -- the mob's roam/attack "AI state" hooks
// (move-tick cooldown gating and the idle-roam decision) that js/mobai.js
// (the actual per-tick AI loop, a separate top-level file) calls into every
// game tick. Named mobaistate.js (component: MobAIState) to stay distinct
// from that unrelated top-level mobai.js.
//
// NOTE: `aiState` itself (the state *value*, e.g. mobState.IDLE/AGGRO/...)
// stays a plain field directly on Mob rather than moving into this
// component -- it's read directly (not through a method) from several
// external files (callbacks/mobcallback.js, mobai.js, packets/
// combathandler.js), so hiding it behind a component instance would break
// every one of those direct `mob.aiState` reads. Only the methods that
// read/mutate it move here; they operate on entity.aiState via the usual
// constructor(entity) back-reference.
class MobAIState {
    constructor(entity) {
        this.entity = entity;
    }

    setMoveAI(duration) {
        this.entity.moveAICooldown = new Timer(duration);
    }

    canMoveAI() {
        return this.entity.moveAICooldown.isOver();
    }

    resetMoveAI(time) {
        this.entity.moveAICooldown.lastTime = time;
    }

    setAiState(state) {
        //if (this.aiState === mobState.RETURNING)
        //console.error("mob, setAiState - state:"+state);
        //try { throw new Error(); } catch(err) { console.error(err.stack); }
        this.entity.aiState = state;
        //console.info(this.id + " has set aiState: " + state);
    }

    goRoam(pos) {
        const entity = this.entity;
        // FIX (mobs roaming out of their area): the roam destination was always
        // inside the area, but the route to it wasn't checked -- an L-shaped
        // direct path can cut outside an ellipse, and a path round an obstacle
        // can detour well outside the area. While roamArea is set, the mob's
        // onRequestPath (callbacks/mobcallback.js) refuses any path that leaves
        // it, so the mob just stays put and tries another spot later.
        entity.roamArea = entity.area || null;
        try {
            entity.go(pos.x, pos.y);
        } finally {
            entity.roamArea = null;
        }

        if (entity.path) {
            entity.setAiState(mobState.ROAMING);
            entity.spawnX = pos.x;
            entity.spawnY = pos.y;
        }
    }

    // FIX: dropped a dead `!entity.isReturning` check. `isReturning` was set
    // to `false` once in the Mob constructor and never assigned anywhere
    // else, so it was always `true`-negated here -- a no-op condition that
    // implied a "returning to spawn" guard this method didn't actually have.
    // The real guard is `entity.aiState === mobState.IDLE` below: a mob
    // that's returning to spawn has aiState === mobState.RETURNING (see
    // MobRespawn.returnToSpawn()), which already fails this check on its
    // own, so removing the dead field changes nothing behaviorally.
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
