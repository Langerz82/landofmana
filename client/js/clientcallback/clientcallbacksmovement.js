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

// Mixin extracted from clientcallbacks.js: entity movement sync (onEntityMove, onEntityMovePath).
// Applied onto ClientCallbacks.prototype via install*(...) call in clientcallbacks.js; not a standalone class.
import { game } from '../context.js';
import { G_ROUNDTRIP, G_LATENCY, G_UPDATE_INTERVAL } from '../constants.js';
import Utils from '../utils.js';
import log from '../log.js';

// FIX: game.unknownEntityDrops (below) is only ever cleaned up per-id when
// that entity actually spawns (see clientcallbacksspawn.js) -- an id that
// gets its MOVE/MOVEPATH packets dropped repeatedly but never spawns on this
// client (e.g. it's simply never in range/interest for this player) leaked
// an entry forever, growing unbounded over a long session. This is
// temporary DEBUG-VERIFY instrumentation for tracking down the "monster
// teleport" bug, not something worth a bigger structural fix, but it should
// still be bounded rather than leak indefinitely -- prune the oldest entries
// whenever the table grows past MAX_UNKNOWN_ENTITY_DROPS.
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
            // FIX: removed dead `game.unknownEntities.push(id)` -- that array was
            // never read anywhere, just grew unbounded for the whole session.
            // DEBUG-VERIFY (monster teleport bug): record the position this dropped MOVE
            // packet wanted to set, so spawnEntity() can later compare it against where the
            // entity actually gets spawned and reveal the gap that reads as a teleport.
            // FIX: was an unconditional console.warn - fires on every dropped move packet,
            // which is exactly what happens under packet loss/high latency, flooding the
            // console. Everything else in this file already went through this same gated
            // log.debug migration; this one was added afterward and left ungated.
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
                // FIX: was an unconditional console.warn - desync corrections aren't rare
                // under normal latency, so this could flood the console; gated like the rest
                // of this file's diagnostic logging.
                log.debug('PLAYER NOT IN CORRECT POSITION.');
                // Dirty hack to avoid sending a incorrect packet in forcestop.
                p.resetPosition(x, y);
                p.setFreeze(G_ROUNDTRIP);
                game.client.sendSyncTime(Date.now());
                // FIX: was a bare property reference (no-op); this is clearly meant to force a
                // redraw after resetPosition() corrects a desynced player position
                game.renderer.forceRedraw = true;
            }
            return;
        }

        clearTimeout(entity.movePathTimer);
        entity.setMoveRate(moveSpeed);
        // FIX: removed a dead pre-call (`entity.move(time, orientation, false, x, y)`)
        // that ran before this one whenever `state` was truthy. EntityMoving's move()
        // (entitymovingpath.js) only branches on `state === 1`/`=== 0`/`=== 2` (strict
        // equality), so passing the literal boolean `false` never matched any branch --
        // that call only re-set orientation, which this real call does again anyway.
        // Net effect was identical with or without it; removed as dead code.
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
            // FIX: removed dead `game.unknownEntities.push(id)` -- see onEntityMove above.
            // DEBUG-VERIFY (monster teleport bug): same recording as onEntityMove, but for
            // a dropped path packet - path[0] is where it would have first snapped to.
            // FIX: was an unconditional console.warn - same flooding risk as onEntityMove
            // above, gated the same way.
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
