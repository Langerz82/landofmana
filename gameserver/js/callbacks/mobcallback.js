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
import { mobState, G_DEBUG } from '../core/constants.js';
import Player from '../entity/player/player.js';
import { PlayerEvent } from '../world/taskhandler.js';
import { Types } from '../core/common.js';

class MobCallback {
    constructor() {}

    setCallbacks(entity) {
        entity.respawner.onRespawn(function () {
            this.respawner.respawn();

        });

        entity.onStep(function (x, y) {
            return;
        });

        entity.onRequestPath(function (x, y) {
            const ignored = [this];

            if (this.target) ignored.push(this.target);

            const path = this.map.entities.findPath(this, x, y, ignored);

            // a roam (mobaistate.js goRoam) may only walk inside the mob's area
            if (path && this.roamArea && !this.roamArea.containsPath(path))
                return null;

            if (G_DEBUG && path && path.length === 1)
                console.error(this.id + ' ' + JSON.stringify(path));

            if (path && path.length > 1) {
                this.orientation = this.getOrientation(
                    [this.x, this.y],
                    path[1]
                );
                const msg = new Messages.MovePath(this, path);

                this.map.entities.sendNeighbours(this, msg);
                return path;
            }
            return null;
        });

        entity.onStopPathing(function (x, y) {
            // TEMP-DEBUG: see the matching note in mob.js returnToSpawn()/
            // returnedToSpawn(). This fires on every clean path completion,
            // not just RETURNING ones -- filter the log for this mob's id.
            if (G_DEBUG)
                console.info(
                    'RETURNING-DEBUG onStopPathing id=' +
                        this.id +
                        ' aiState=' +
                        this.aiState +
                        ' x=' +
                        x +
                        ' y=' +
                        y
                );

            if (this.aiState === mobState.RETURNING) {
                this.respawner.returnedToSpawn();
            }

            if (!this.hasTarget()) this.aiHandler.setAiState(mobState.IDLE);

            if (this.aiState === mobState.CHASING)
                this.mobAI.checkReturn(this, x, y);
        });

        entity.onStartPathing(function () {});

        entity.onAbortPathing(function (path, x, y) {
            const msg = new Messages.Move(
                this,
                this.orientation,
                2,
                this.x,
                this.y
            );
            this.map.entities.sendNeighbours(this, msg);

            // TEMP-DEBUG: see the matching note in mob.js returnToSpawn()/
            // returnedToSpawn(). If this ever logs with aiState RETURNING,
            // that's proof case 4 (interrupted return path) is actually
            // reachable in live play, not just in theory.
            if (G_DEBUG)
                console.info(
                    'RETURNING-DEBUG onAbortPathing id=' +
                        this.id +
                        ' aiState=' +
                        this.aiState +
                        ' x=' +
                        x +
                        ' y=' +
                        y
                );

            if (this.aiState === mobState.RETURNING) {
                this.respawner.returnedToSpawn();
                return;
            }

            if (!this.target) this.aiHandler.setAiState(mobState.IDLE);
        });

        entity.onKilled(function (attacker, damage) {
            if (attacker instanceof Player) {
                attacker.skillHandler.setXPs();
                this.world.taskHandler.processEvent(
                    attacker,
                    PlayerEvent(Types.EventType.DAMAGE, this, damage)
                );
            }
        });

        entity.onDeath(function (attacker) {
            if (attacker instanceof Player) {
                this.world.taskHandler.processEvent(
                    attacker,
                    PlayerEvent(Types.EventType.KILLMOB, this, 1)
                );
            }
            this.world.loot.handleDropItem(this, attacker);
        });
    }
}

export default MobCallback;
