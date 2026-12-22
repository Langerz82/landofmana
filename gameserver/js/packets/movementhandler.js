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
import { Types } from '../core/common.js';
import { G_TILESIZE, G_DEBUG, G_MOVE_DELAY } from '../core/constants.js';
import { tryMoveTo, tryStartPath } from './movevalidator.js';

// Split out of packethandler.js -- CW_MOVE/CW_MOVEPATH/CW_TELEPORT_MAP, the
// three packets that move a player around (in-place stepping, click-to-move
// pathing, and map-to-map teleports/doors). Same constructor(packetHandler)
// convention as the other split-out handlers (combathandler.js,
// skillactionhandler.js, ...): cache `player`/`world` up front, reach back
// through `this.ph` for the couple of things that still live on the core
// PacketHandler (send()).
// How far (in pixels) outside a door's own rectangle the player may still be
// when using it. The server's path simulation can trail the client's by a
// network round trip when the client walks onto a door, so a strict
// "standing inside the door" check would reject legitimate teleports.
const DOOR_SLACK = G_TILESIZE * 4;

// Portal id the clients send for the admin-only "/warp [map]" chat command (doors are 0 and up, -1 is
// the town warp button and the login entry).
const WARP_PORTAL = -2;

// Tile offset (in pixels, a whole number of tiles) of position `v` from the start of a door
// spanning [start, start + size), clamped to the door -- used by edge doors (door.rel).
function relDoorOffset(v, start, size) {
    const tiles = Math.max(1, Math.floor(size / G_TILESIZE));
    const t = Math.floor((v - start) / G_TILESIZE);
    return Math.min(tiles - 1, Math.max(0, t)) * G_TILESIZE;
}

function isNearDoor(p, door) {
    const dx = Math.max(door.x - p.x, 0, p.x - (door.x + door.width));
    const dy = Math.max(door.y - p.y, 0, p.y - (door.y + door.height));
    return dx <= DOOR_SLACK && dy <= DOOR_SLACK;
}

class MovementHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.player = this.ph.player;
        this.world = this.ph.world;

        // Packets held back by defer(), in the order they must run.
        this.pendingTimers = new Set();
        this.lastDue = 0;
        this.closed = false;
    }

    // Runs `run` once the packet stamped `clientTime` (the client's world
    // time when it sent it, synced to the server clock by BI_SYNCTIME) is
    // G_MOVE_DELAY old -- the moment the client itself starts that move --
    // waiting at most G_MOVE_DELAY. A packet with no stamp (clientTime null)
    // gets no wait of its own; it is only queued behind any packets still
    // being held, so the player's packets always run in the order they
    // arrived (e.g. an attack or a door teleport never runs before the move
    // that got the player there).
    defer(clientTime, run) {
        const now = Date.now();
        let due = now;
        const sent = Number(clientTime);
        if (clientTime !== null && clientTime !== undefined && Number.isFinite(sent))
            due = now + Math.min(G_MOVE_DELAY, Math.max(0, sent + G_MOVE_DELAY - now));
        if (due < this.lastDue) due = this.lastDue;
        this.lastDue = due;

        if (due <= now && this.pendingTimers.size === 0) {
            run();
            return;
        }

        const self = this;
        const timer = setTimeout(function () {
            self.pendingTimers.delete(timer);
            if (self.closed) return;
            run();
        }, due - now);
        this.pendingTimers.add(timer);
    }

    hasPending() {
        return this.pendingTimers.size > 0;
    }

    // Connection closed: drop anything still held.
    close() {
        this.closed = true;
        for (const timer of this.pendingTimers) clearTimeout(timer);
        this.pendingTimers.clear();
    }

    // CW_MOVE: [time, entityId, state, orientation, x, y]
    //   state 0 = key released, stopped at x,y
    //   state 1 = key pressed/turned at x,y, now walking `orientation`
    //   state 2 = click-to-move path aborted, stopped at x,y
    // All validation lives in movevalidator.js; a rejected packet is
    // corrected exactly once, back to the server's own position.
    handleMoveEntity(message) {
        const entityId = parseInt(message[1]),
            state = parseInt(message[2]),
            orientation = parseInt(message[3]),
            x = parseInt(message[4]),
            y = parseInt(message[5]);

        const p = this.player;
        if (entityId !== p.id) return;

        if (!tryMoveTo(p, x, y)) {
            if (G_DEBUG)
                console.warn(
                    `handleMoveEntity - rejected state:${state} x:${x} y:${y} p.x:${p.x} p.y:${p.y}`
                );
            p.resetMove(p.x, p.y);
            return;
        }

        p.fixMove(x, y);
        // Walking (key pressed) cancels a harvest; a stop cancels it only when
        // the player ended up off the spot it was started from.
        if (state === 1) p.harvest.cancel();
        else p.harvest.cancelIfMovedFrom(x, y);
        if (state === 2) return;
        if (state === 1) p.startKeyMove(orientation);

        const msg = new Messages.Move(p, orientation, state, x, y);
        p.map.entities.sendNeighbours(p, msg, p);
    }

    // CW_MOVEPATH: [time, entityId, orientation, interrupted, path]
    handleMovePath(message) {
        const time = parseInt(message[0]),
            entityId = parseInt(message[1]),
            interrupted = parseInt(message[3]) !== 0,
            path = message[4];

        const p = this.player;
        if (entityId !== p.id) return;

        if (!tryStartPath(p, path)) {
            if (G_DEBUG)
                console.warn(
                    'handleMovePath - rejected path: ' + JSON.stringify(path)
                );
            p.resetMove(p.x, p.y);
            return;
        }

        // A new click-to-move path cancels a running harvest, and a harvest
        // queued for the end of an earlier path (worldactionhandler.js).
        p.harvest.cancel();

        p.fixMove(path[0][0], path[0][1]);
        p.movePath([time, interrupted], path);

        const msg = new Messages.MovePath(p, path);
        p.map.entities.sendNeighbours(p, msg);
    }

    // TODO - enterCallback x,y not being overridden sometimes,
    // and sending to wrong Map.
    handleTeleportMap(msg) {
        console.info('handleTeleportMap');
        const self = this;
        const mapId = parseInt(msg[0]),
            status = parseInt(msg[1]);
        console.info('status=' + status);
        let x = parseInt(msg[2]),
            y = parseInt(msg[3]);
        const portalId = parseInt(msg[4]);

        const p = this.player;
        // "/warp <map> <gx> <gy>" (admins): the tile to land on, in the target map's own tiles
        const warpTile = portalId === WARP_PORTAL && status === 0 && x >= 0 && y >= 0
            ? { gx: Math.floor(x), gy: Math.floor(y) } : null;
        if (status <= 0) {
            x = -1;
            y = -1;
        }

        // A refused transition request (status 0) is answered with status -1 and the player's
        // current map, so the client goes back to the map it is still on instead of waiting
        // forever on the one it already started loading.
        const reject = function (why) {
            console.info(why);
            if (status !== 0 || !p.map) return;
            self.ph.send([
                Types.Messages.WC_TELEPORT_MAP,
                p.map.index,
                -1,
                p.x,
                p.y,
                -1
            ]);
        };

        if (mapId < 0 || !self.world.maps[mapId]) {
            reject('Map non-index');
            return;
        }

        const map = self.world.maps[mapId];
        if (!(map && map.isReady)) {
            reject('Map non-existant or not ready');
            return;
        }

        if (portalId >= 0 && portalId >= p.map.doors.length) {
            reject('Teleport does not exist.');
            return;
        }

        if (status === 0 && p.freeze && !p.returnTo) {
            reject('Player is stunned.');
            return;
        }

        if (status === 0) {
            let pos = { x: p.x, y: p.y };
            let isDoor = false;
            if (portalId === WARP_PORTAL && !p.isAdmin) {
                self.ph.send(new Messages.Notify('CHAT', 'ADMIN_DENIED').serialize());
                reject('Warp command from a player who is not an admin rejected.');
                return;
            }
            if (portalId === -1 && map !== p.map && mapId !== 0 && !p.isAdmin) {
                reject('Teleport without a door to map ' + mapId + ' rejected.');
                return;
            }
            let warpPos = null;
            // Entering the world: back to where they were when they left it.
            const back = p.returnTo;
            p.returnTo = null;
            if (back && portalId === -1 && map === back.map) warpPos = { x: back.x, y: back.y };
            if (warpTile) {
                // an admin warp to a given tile: it must be on the map and not solid
                const why = warpTile.gx >= map.width || warpTile.gy >= map.height
                    ? 'is outside ' + (map.name || 'map ' + mapId) + ' (' + map.width + 'x' + map.height + ')'
                    : map.isCollidingPoint(warpTile.gx * G_TILESIZE + (G_TILESIZE >> 1), warpTile.gy * G_TILESIZE + (G_TILESIZE >> 1))
                      ? 'on ' + (map.name || 'map ' + mapId) + ' is a collision tile'
                      : null;
                if (why) {
                    self.ph.send(new Messages.Notify('CHAT', 'ADMIN_MESSAGE',
                        ['Cannot warp: tile ' + warpTile.gx + ',' + warpTile.gy + ' ' + why + '.']).serialize());
                    reject('Warp to tile ' + warpTile.gx + ',' + warpTile.gy + ' of map ' + mapId + ' refused: ' + why);
                    return;
                }
                warpPos = { x: warpTile.gx * G_TILESIZE + (G_TILESIZE >> 1), y: warpTile.gy * G_TILESIZE + (G_TILESIZE >> 1) };
            }
            if (portalId >= 0) {
                const door = p.map.doors[portalId];
                if (door.tmap !== mapId) {
                    // The client's copy of this map (from shared/, sent in shared.zip) and the server's
                    // own (maps/) disagree about where this door leads -- see check-maps.mjs.
                    reject(
                        'Teleport door does not lead to requested map: door ' + portalId + ' of ' +
                            (p.map.name || 'map ' + p.map.index) + ' (' + p.map.index + ') leads to map ' +
                            door.tmap + ' on the server, but the client asked for map ' + mapId + '.'
                    );
                    return;
                }
                if (!isNearDoor(p, door)) {
                    reject('Player is not at teleport door ' + portalId + '.');
                    return;
                }
                // The door's level range, checked here on the server
                // whatever the client did (the clients check the minimum
                // themselves before asking, but not the maximum). The
                // player gets a chat message naming the limits the door
                // actually has; both ends of the range are allowed.
                if (p.level < door.minLevel || p.level > door.maxLevel) {
                    let notice;
                    if (door.hasMinLevel && door.hasMaxLevel)
                        notice = new Messages.Notify('CHAT', 'TELEPORT_LEVEL_REQUIRED', [
                            door.minLevel,
                            door.maxLevel
                        ]);
                    else if (p.level < door.minLevel)
                        notice = new Messages.Notify('CHAT', 'TELEPORT_LEVEL_MIN', [door.minLevel]);
                    else
                        notice = new Messages.Notify('CHAT', 'TELEPORT_LEVEL_MAX', [door.maxLevel]);
                    p.sendPlayer(notice);
                    reject(
                        'Teleport door level requirement not met: player ' +
                            p.name +
                            ' (level ' +
                            p.level +
                            ') at door ' +
                            portalId +
                            ' of ' +
                            (p.map.name || 'map ' + p.map.index) +
                            ' to map ' +
                            mapId +
                            ', needs level ' +
                            (door.hasMinLevel ? door.minLevel : 1) +
                            (door.hasMaxLevel ? '-' + door.maxLevel : '+') +
                            '.'
                    );
                    return;
                }
                if (door.tx >= 0 && door.ty >= 0) {
                    pos = { x: door.tx, y: door.ty };
                    if (door.rel) {
                        // edge door between map sections: keep the player's tile offset along
                        // the door, so crossing an edge at row 120 arrives at row 120 of the
                        // neighbouring section (clamped to the door's own extent)
                        pos.x += relDoorOffset(p.x, door.x, door.width);
                        pos.y += relDoorOffset(p.y, door.y, door.height);
                    }
                    pos.x += G_TILESIZE >> 1;
                    pos.y += G_TILESIZE >> 1;
                    isDoor = true;
                }
            }

            // A door must not put the player inside something solid on the destination map (e.g. crossing
            // a split map's edge where the tile across it is a tree or a wall): refuse the teleport, and
            // the client stays where it is (status -1) and won't retry until the player steps off the door.
            if (isDoor && map.isCollidingPoint(pos.x, pos.y)) {
                reject(
                    'Teleport destination ' +
                        Math.floor(pos.x / G_TILESIZE) +
                        ',' +
                        Math.floor(pos.y / G_TILESIZE) +
                        ' on map ' +
                        mapId +
                        ' is a collision tile.'
                );
                return;
            }

            if (!isDoor && !warpPos && !map.hasStartingPosition()) {
                reject(
                    'Map ' + mapId + ' has no starting checkpoint to land on.'
                );
                return;
            }

            if (p.teleportPending) {
                console.warn(
                    'handleTeleportMap - ignoring duplicate status=0 request, transition already in progress for player ' +
                        p.id
                );
                return;
            }
            p.teleportPending = true;

            p.forceStop();
            p.mapStatus = 0;
            p.clearTarget();

            p.handleTeleport();

            p.map.entities.removePlayer(p, false);

            p.setMap(map);

            if (warpPos) {
                pos = warpPos;
            } else if (!isDoor) {
                pos = p.map.getRandomStartingPosition();
            }

            p.map.entities.addPlayer(p);

            p.setPosition(pos.x, pos.y);
            p.forceStop();

            this.ph.send([
                Types.Messages.WC_TELEPORT_MAP,
                mapId,
                1,
                p.x,
                p.y,
                portalId
            ]);
        } else if (status === 1) {
            if (!p.teleportPending) return;
            p.mapStatus = 2;
            p.teleportPending = false;

            p.knownIds = [];

            p.setPosition(p.x, p.y);
            // The player was relocated by the server, so movement
            // validation restarts from here.
            p.setMoveAnchor(p.x, p.y);
            p.map.entities.processWho(p);
            p.map.entities.sendNeighbours(p, new Messages.Spawn(p), p);
            // Which of this map's NPCs have no more quests for us (guide arrows).
            p.quests.sendNpcQuestState(true);
            if (p.rejoined) p.sendRejoinState();

            this.ph.send([
                Types.Messages.WC_TELEPORT_MAP,
                mapId,
                2,
                p.x,
                p.y,
                portalId
            ]);
        }
    }
}

export default MovementHandler;
