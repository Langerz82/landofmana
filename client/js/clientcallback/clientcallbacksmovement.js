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

// Entity movement sync (onEntityMove, onEntityMovePath). Added to ClientCallbacks.prototype by
// clientcallbacks.js.
import { game } from '../context.js';
import { G_ROUNDTRIP, G_LATENCY, G_UPDATE_INTERVAL } from '../constants.js';
import Utils from '../utils.js';
import log from '../log.js';

// An entity that never spawns here would keep its entry in game.unknownEntityDrops forever, so drop
// the oldest ones above this many.
const MAX_UNKNOWN_ENTITY_DROPS = 200;

function recordUnknownEntityDrop(id, entry) {
    game.unknownEntityDrops[id] = entry;

    const ids = Object.keys(game.unknownEntityDrops);
    if (ids.length > MAX_UNKNOWN_ENTITY_DROPS) {
        ids
            .sort(
                (a, b) =>
                    game.unknownEntityDrops[a].droppedAt -
                    game.unknownEntityDrops[b].droppedAt
            )
            .slice(0, ids.length - MAX_UNKNOWN_ENTITY_DROPS)
            .forEach((staleId) => delete game.unknownEntityDrops[staleId]);
    }
}

export function installClientCallbacksMovement(proto) {
    proto.onEntityMove = function (data) {
        const time = Number(data[0]),
            map = Number(data[1]),
            id = Number(data[2]),
            orientation = Number(data[3]),
            state = Number(data[4]),
            moveSpeed = Number(data[5]),
            x = Number(data[6]),
            y = Number(data[7]);

        if (
            game.mapStatus < 2 ||
            game.mapIndex !== map ||
            map !== game.player.mapIndex
        )
            return;

        const entity = game.getEntityById(id);
        if (!entity) {
            log.info('UNKNOWN ENTITY');
            // Diagnostic: where this dropped move wanted the entity, for spawnEntity() to compare
            // with where it appears.
            log.debug(
                '[teleport-debug] onEntityMove dropped id=' +
                    id +
                    ' wanted=(' +
                    x +
                    ',' +
                    y +
                    ') atTime=' +
                    time
            );
            recordUnknownEntityDrop(id, {
                x,
                y,
                time,
                source: 'move',
                droppedAt: Date.now()
            });
            return;
        }
        if (entity.isDying || entity.isDead) {
            log.info('ENTITY DYING OR DEAD CANT MOVE');
            return;
        }

        if (entity === game.player) {
            const p = entity;
            if (!p || p.isDying || p.isDead) return;

            if (!(p.x === x && p.y === y)) {
                log.debug('PLAYER NOT IN CORRECT POSITION.');
                // Dirty hack to avoid sending a incorrect packet in forcestop.
                p.resetPosition(x, y);
                p.setFreeze(G_ROUNDTRIP);
                game.client.sendSyncTime(Date.now());
                game.renderer.forceRedraw = true;
            }
            return;
        }

        clearTimeout(entity.movePathTimer);
        entity.setMoveRate(moveSpeed);
        entity.move(time, orientation, state, x, y);
    };

    proto.onEntityMovePath = function (data) {
        const time = Number(data.shift()),
            map = Number(data.shift()),
            id = Number(data.shift());
        data.shift(); // orientation: the path gives it
        data.shift(); // whether it was interrupted
        const moveSpeed = Number(data.shift());

        const path = data;

        if (
            game.mapStatus < 2 ||
            game.mapIndex !== map ||
            map !== game.player.mapIndex
        )
            return;

        let entity = game.getEntityById(id);

        if (id === game.player.id) return;

        if (!entity) {
            // Diagnostic, as in onEntityMove. path[0] is where the entity would have been first.
            log.debug(
                '[teleport-debug] onEntityMovePath dropped id=' +
                    id +
                    ' wanted=(' +
                    path[0][0] +
                    ',' +
                    path[0][1] +
                    ') atTime=' +
                    time
            );
            recordUnknownEntityDrop(id, {
                x: path[0][0],
                y: path[0][1],
                time,
                source: 'movePath',
                droppedAt: Date.now()
            });
            return;
        }

        if (entity.isDying || entity.isDead) return;

        if (entity === game.player) return;

        let lockStepTime =
            G_LATENCY - (Utils.getWorldTime() - time) + G_UPDATE_INTERVAL;
        lockStepTime = Utils.clamp(0, G_LATENCY, lockStepTime);

        // (this path is newer than any move still waiting for its moment)
        clearTimeout(entity.movePathTimer);
        clearTimeout(entity.moving_callback);
        entity.moving_callback = null;
        entity.forceStop();
        entity.setPosition(path[0][0], path[0][1]);

        const movePathFunc = function () {
            if (entity.isDying || entity.isDead) {
                entity.forceStop();
                return;
            }

            if (path.length < 2) return;

            if (moveSpeed) {
                entity.setMoveRate(moveSpeed);
            }

            entity.movePath(path);
            entity = null;
        };

        if (lockStepTime === 0) movePathFunc();
        else entity.movePathTimer = setTimeout(movePathFunc, lockStepTime);
    };
}
