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

// Map transitions (onPlayerTeleportMap). Added to ClientCallbacks.prototype by clientcallbacks.js.
import Pathfinder from '../map/pathfinder.js';
import { game } from '../context.js';
import log from '../log.js';

export function installClientCallbacksMap(proto) {
    proto.onPlayerTeleportMap = function (data) {
        const mapId = Number(data[0]),
            x = Number(data[2]),
            y = Number(data[3]),
            portalId = Number(data[4]);
        const status = Number(data[1]);
        // status 2 (placed on the new map) only counts once the map has loaded and the player stands on it
        // (fnReady below sets mapStatus to 2 then): until then the player stays frozen (gamemovement.js's
        // freezeForTeleport(), playerlocalmovement.js's stop())
        if (status !== 2) game.mapStatus = status;
        const p = game.player;

        log.info(
            'ON PLAYER TELEPORT MAP:' +
                mapId +
                'status: ' +
                status +
                ',x:' +
                x +
                ',y:' +
                y
        );

        if (status === -1) {
            // The server refused the transition and is still keeping the player on map `mapId`
            // (the map they were on): go back to that map if another one was already loaded.
            if (
                game.prevMap &&
                game.prevMap.mapIndex === mapId &&
                game.currentMap !== game.prevMap
            ) {
                game.currentMap = game.prevMap;
            }
            game.mapIndex = mapId;
            game.mapStatus = 2;
            p.forceStop();
            p.clearTarget();
            p.freeze = false;
            p.suppressTeleportCheck = false;
            p.refusedDoorAt = { x: p.x, y: p.y };
            return;
        }

        if (status === 1) {
            // also covers map changes the server starts itself (e.g. a respawn): frozen until placed
            game.freezeForTeleport();
            log.info('spawnMap');

            // blankFrame below wipes the tiles for one frame, to hide a new screen loading in. When
            // the destination is already on the screen nothing changes, and it would only flash
            // black. Worked out here because it needs the map the player is leaving, before
            // game.mapIndex changes below.
            const isSameScreen =
                game.mapIndex === mapId &&
                !!game.currentMap &&
                game.camera.isVisiblePosition(x, y);

            p.forceStop();
            game.mapIndex = mapId;
            p.mapIndex = mapId;
            p.clearTarget();
            game.initPlayer();
            // After initPlayer(), whose forceStop() clears freeze. The player has to stay frozen
            // until the teleport is complete (status 2 below): x/y are still those of the old door,
            // and on a same-map teleport any movement event would use that door again.
            p.freeze = true;
            // `game.prevMap` is a plain Map instance (map/mapcamera.js's
            // own render-grid/camera logic is merged onto Map.prototype - see its own
            // header comment), so `.doors` is read straight off it now, no getMap(0)
            // indirection needed. Still guarded against `game.prevMap` itself
            // being unset (e.g. the very first spawn, which never sets
            // prevMap - see gamemovement.js's teleportMaps()) rather than
            // assuming it's always populated by this point.
            const prevMap = game.prevMap;
            if (
                prevMap &&
                portalId >= 0 &&
                portalId < prevMap.doors.length
            ) {
                const portal = prevMap.doors[portalId];
                const orientation = portal.orientation;
                p.orientation = orientation;
                p.suppressTeleportCheck = true;
                // remembered until the player is placed (status 2), for the arrival-door guard below
                p.teleportOrientation = orientation;
            } else {
                p.teleportOrientation = null;
            }

            game.renderer.clearEntities();

            delete game.entities;
            game.entities = new Map();
            game.npc = {}; // else guide arrows still point at the last map's NPCs
            if (game.story) game.story.exits = []; // the last map's; the server sends this one's
            delete game.camera.entities;
            game.camera.entities = {};
            delete game.camera.outEntities;
            game.camera.outEntities = {};
            delete game.items;
            game.items = {};

            log.info('Map loaded.');
            this.client.sendTeleportMap([mapId, 1, x, y, -1]);
            if (!isSameScreen) {
                game.renderer.blankFrame = true;
            }
        }

        if (status === 2) {
            log.info('spawnMap - Loaded');

            p.setPositionSpawn(x, y);

            const c = game.camera;

            game.initGrid();
            c.setRealCoords();

            game.pathfinder = new Pathfinder(0, 0);
            log.info('spawnMap - Cleared');

            const fnReady = function () {
                log.info('spawnPlayer - started');

                const p = game.player;

                game.addEntity(p);
                // The camera's draw lists were emptied when the transition started (status 1), and addEntity()
                // only puts an entity back on them if the camera already counts its tile as on screen. At this
                // point the camera can still be where it was on the previous map (e.g. at the top of a section
                // while the player arrives at the bottom of the next one), so the player stayed undrawn until
                // they moved. The player is the camera's focus and is always drawn: put them back directly.
                game.camera.entities[p.id] = p;
                game.camera.outEntities[p.id] = p;

                game.audioManager.updateMusic();

                game.mapStatus = 2;

                log.info('moveGrid');

                game.renderer.forceRedraw = true;
                log.info('spawnPlayer - finished');

                p.forceStop();

                // Not left to forceStop(): that skips stop(), which clears freeze, while the player
                // is mid-swing, and the player would never move again.
                p.freeze = false;

                // The teleport is over, so doors work again (see checkTeleport() in
                // gamecallbacks.js).
                p.suppressTeleportCheck = false;

                // Arrival-door guard (see checkTeleport in gamecallbacks.js): when a door drops the
                // player on a tile that is itself a door, that door stays inactive while the player
                // keeps the orientation the teleport gave them, so it can't send them straight back.
                // Turning (or stepping off the door) makes it a normal door again.
                // The same after a warp or a respawn that happens to land on a door (with the orientation the
                // player arrived with).
                const arrivalDoor = game.currentMap.getDoor(p);
                p.arrivalDoorGuard = arrivalDoor
                    ? {
                          door: arrivalDoor,
                          orientation:
                              p.teleportOrientation != null ? p.teleportOrientation : p.orientation
                      }
                    : null;
                p.teleportOrientation = null;

                // Movement keys held through the teleport keep moving the player straight away. While they
                // stay held, the door the player arrived on stays inactive whichever way they face, so holding
                // the key that walked them in can't send them straight back. Letting go of every movement key
                // (or stepping off the door) makes it a normal door again.
                const held = game.app.resumeHeldKeys();
                if (p.arrivalDoorGuard && held) p.arrivalDoorGuard.untilRelease = true;
                // No movement key held now that the teleport has finished (e.g. it was let go while the next
                // section was loading): make sure the player stands still -- no walk left over from before the
                // teleport and no queued move retry starting one.
                if (!held) {
                    clearTimeout(p.moveRetryTimeout);
                    p.keyMove = false;
                    p.stopKeyMove = false;
                    p.moveOrientation = 0;
                    p.forceStop();
                }
            };

            game.currentMap.allReady(function () {
                // Nothing reads this at the moment.
                this.allready = true;
                fnReady();
            });
        }
    };
}
