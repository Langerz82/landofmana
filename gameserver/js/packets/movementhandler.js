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
import Tutorial from '../quests/tutorial.js';
import { G_TILESIZE, G_DEBUG, G_MOVE_DELAY } from '../core/constants.js';
import { tryMoveTo, tryStartPath } from './movevalidator.js';

// Moving around: single steps (CW_MOVE), click-to-move paths (CW_MOVEPATH), and
// doors and warps (CW_TELEPORT_MAP).

// How far (in pixels) outside a door's own rectangle the player may still be
// when using it. The server's path simulation can trail the client's by a
// network round trip when the client walks onto a door, so a strict "standing
// inside the door" check would reject legitimate teleports.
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
    // Everyone around is told, whichever it is: without a stop, they would go on
    // seeing the player walk the rest of a path that was cut short.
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
            this.ph.worldActionHandler.processHarvest();
            return;
        }

        p.fixMove(x, y);
        // Walking (key pressed) cancels a harvest; a stop cancels it only when
        // the player ended up off the spot it was started from.
        if (state === 1) p.harvest.cancel();
        else {
            p.harvest.cancelIfMovedFrom(x, y);
            this.ph.worldActionHandler.processHarvest();
        }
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
            this.ph.worldActionHandler.processHarvest();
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

    // CW_TELEPORT_MAP: [map, status, x, y, portal], sent twice. First (status 0)
    // the client asks to go: checked, then the player is moved at once
    // (_moveToMap()) and answered with status 1 and their place there. Once it
    // has loaded the map the client says so (status 1): they appear to everyone
    // else, and are answered with status 2 (_arriveOnMap()).
    handleTeleportMap(msg) {
        const mapId = parseInt(msg[0]),
            status = parseInt(msg[1]),
            portalId = parseInt(msg[4]);
        console.debug('handleTeleportMap, status=' + status);

        const map = this.world.maps[mapId];
        const refused = this._checkTeleportMap(mapId, map, portalId);
        if (refused) {
            console.info(refused);
            if (status === 0) this._sendTeleportRefused();
        } else if (status === 0) {
            this._requestTeleport({
                mapId,
                map,
                portalId,
                x: parseInt(msg[2]),
                y: parseInt(msg[3])
            });
        } else if (status === 1) {
            this._arriveOnMap(mapId, portalId);
        }
    }

    _requestTeleport(request) {
        const p = this.player;
        const refused = this._checkMayTeleport(request);
        const dest = refused ? { refused } : this._findDestination(request);
        if (dest.refused) {
            console.info(dest.refused);
            this._sendTeleportRefused();
            return;
        }
        if (p.teleportPending) {
            console.warn(
                'handleTeleportMap - ignoring duplicate status=0 request, transition already in progress for player ' +
                    p.id
            );
            return;
        }
        // SECURITY: used up only now that they really go. A refused request must
        // leave it, or entering their own map next would put them at its start,
        // out of the fight they came back to.
        p.returnTo = null;
        this._moveToMap(request.map, dest.at);
        this._sendTeleportMap(request.mapId, 1, request.portalId);
    }

    _sendTeleportMap(mapId, status, portalId) {
        const p = this.player;
        this.ph.sendPlayer(new Messages.TeleportMap(mapId, status, p.x, p.y, portalId));
    }

    // A refused request is answered with status -1 and the player's current map,
    // so the client goes back to the map it is still on instead of waiting
    // forever on the one it already started loading.
    _sendTeleportRefused() {
        if (this.player.map) this._sendTeleportMap(this.player.map.index, -1, -1);
    }

    // ---- 1. May they? Each check returns why not, or null; those the player
    // should hear about send the notice themselves. ----

    // For both packets.
    _checkTeleportMap(mapId, map, portalId) {
        if (mapId < 0 || !map) return 'Map non-index';
        if (!map.isReady) return 'Map non-existant or not ready';
        if (portalId >= 0 && portalId >= this.player.map.doors.length)
            return 'Teleport does not exist.';
        return null;
    }

    _checkMayTeleport({ mapId, map, portalId }) {
        const p = this.player;
        // SECURITY: or the dead could leave through a door, or for town, before they
        // revive.
        if (p.isDead) return 'Player is dead.';
        // (a player just entering the world may)
        if (p.freeze && !p.returnTo) return 'Player is stunned.';
        if (p.isAdmin) return null;
        if (portalId === WARP_PORTAL) {
            this.ph.sendPlayer(new Messages.Notify('CHAT', 'ADMIN_DENIED'));
            return 'Warp command from a player who is not an admin rejected.';
        }
        if (portalId === -1 && map !== p.map && mapId !== 0)
            return 'Teleport without a door to map ' + mapId + ' rejected.';
        if (portalId === -1 && this._isLeavingFight(map)) {
            this.ph.sendPlayer(new Messages.Notify('CHAT', 'TELEPORT_IN_COMBAT'));
            return 'Teleport without a door while in combat rejected.';
        }
        return null;
    }

    // SECURITY: the town warp is no way out of a fight, as losing the connection
    // isn't (net/linger.js). Entering the map they are already on is no warp: the
    // client does it after logging in, also when it comes back in the middle of a
    // fight.
    _isLeavingFight(map) {
        const p = this.player;
        const isEntering = p.mapStatus < 2 && map === p.map;
        return !isEntering && p.isInFight();
    }

    _checkDoor(door, { mapId, portalId }) {
        const p = this.player;
        const mapName = (p.map.name || 'map ' + p.map.index);
        // The client's copy of this map (from shared/, sent in shared.zip) and the
        // server's own (maps/) disagree about where this door leads -- see
        // check-maps.mjs.
        if (door.tmap !== mapId)
            return 'Teleport door does not lead to requested map: door ' + portalId + ' of ' +
                mapName + ' (' + p.map.index + ') leads to map ' + door.tmap +
                ' on the server, but the client asked for map ' + mapId + '.';
        if (!isNearDoor(p, door)) return 'Player is not at teleport door ' + portalId + '.';
        // The door's level range, checked here on the server whatever the client
        // did (the clients check the minimum themselves before asking, but not the
        // maximum). Both ends of the range are allowed.
        if (p.level < door.minLevel || p.level > door.maxLevel) {
            p.sendPlayer(this._doorLevelNotice(door));
            return 'Teleport door level requirement not met: player ' + p.name +
                ' (level ' + p.level + ') at door ' + portalId + ' of ' + mapName +
                ' to map ' + mapId + ', needs level ' +
                (door.hasMinLevel ? door.minLevel : 1) +
                (door.hasMaxLevel ? '-' + door.maxLevel : '+') + '.';
        }
        return null;
    }

    // Names only the limits the door actually has.
    _doorLevelNotice(door) {
        if (door.hasMinLevel && door.hasMaxLevel)
            return new Messages.Notify('CHAT', 'TELEPORT_LEVEL_REQUIRED', [door.minLevel, door.maxLevel]);
        if (this.player.level < door.minLevel)
            return new Messages.Notify('CHAT', 'TELEPORT_LEVEL_MIN', [door.minLevel]);
        return new Messages.Notify('CHAT', 'TELEPORT_LEVEL_MAX', [door.maxLevel]);
    }

    // ---- 2. Where to? { at: {x, y} }, { at: null } for the start of the map,
    // or { refused: why }. ----

    _findDestination(request) {
        const p = this.player;
        const { mapId, map, portalId, x, y } = request;
        // Entering the world: back to where they were when they left it.
        const back = p.returnTo;

        if (portalId === WARP_PORTAL && x >= 0 && y >= 0) return this._warpDestination(request);
        if (portalId >= 0) {
            const door = p.map.doors[portalId];
            const refused = this._checkDoor(door, request);
            if (refused) return { refused };
            if (door.tx >= 0 && door.ty >= 0) return this._doorDestination(door, request);
        }
        if (back && portalId === -1 && map === back.map) return { at: { x: back.x, y: back.y } };
        if (!map.hasStartingPosition())
            return { refused: 'Map ' + mapId + ' has no starting checkpoint to land on.' };
        const at = map.getRandomStartingPosition();
        if (!at) return { refused: 'Map ' + mapId + ' has no free ground at its starting checkpoint.' };
        return { at };
    }

    // "/warp <map> <gx> <gy>" (admins): a tile of the target map, which must be
    // on it and not solid.
    _warpDestination({ mapId, map, x: gx, y: gy }) {
        const at = {
            x: gx * G_TILESIZE + (G_TILESIZE >> 1),
            y: gy * G_TILESIZE + (G_TILESIZE >> 1)
        };
        const mapName = map.name || 'map ' + mapId;
        let why = null;
        if (gx >= map.width || gy >= map.height)
            why = 'is outside ' + mapName + ' (' + map.width + 'x' + map.height + ')';
        else if (map.isCollidingPoint(at.x, at.y)) why = 'on ' + mapName + ' is a collision tile';
        if (!why) return { at };

        const tile = gx + ',' + gy;
        this.ph.sendPlayer(new Messages.Notify('CHAT', 'ADMIN_MESSAGE', ['Cannot warp: tile ' + tile + ' ' + why + '.']));
        return { refused: 'Warp to tile ' + tile + ' of map ' + mapId + ' refused: ' + why };
    }

    _doorDestination(door, { mapId, map }) {
        const p = this.player;
        const at = { x: door.tx, y: door.ty };
        if (door.rel) {
            // edge door between map sections: keep the player's tile offset along
            // the door, so crossing an edge at row 120 arrives at row 120 of the
            // neighbouring section (clamped to the door's own extent)
            at.x += relDoorOffset(p.x, door.x, door.width);
            at.y += relDoorOffset(p.y, door.y, door.height);
        }
        at.x += G_TILESIZE >> 1;
        at.y += G_TILESIZE >> 1;
        // A door must not put the player inside something solid on the destination map (e.g. crossing
        // a split map's edge where the tile across it is a tree or a wall): refuse the teleport, and
        // the client stays where it is (status -1) and won't retry until the player steps off the door.
        if (map.isCollidingPoint(at.x, at.y))
            return {
                refused: 'Teleport destination ' + Math.floor(at.x / G_TILESIZE) + ',' +
                    Math.floor(at.y / G_TILESIZE) + ' on map ' + mapId + ' is a collision tile.'
            };
        return { at };
    }

    // ---- 3. Go. ----

    // Takes the player to `at` on `map` (null: one of its starting positions). They
    // get no more packets from the map until their client has loaded it.
    _moveToMap(map, at) {
        const p = this.player;
        p.teleportPending = true;
        p.harvest.cancel(); // also one queued for when they stop
        // nor does an attack held for the last map land on this one
        clearTimeout(p.pendingAttack);
        p.pendingAttack = null;
        p.forceStop();
        p.mapStatus = 0;
        p.clearTarget();
        p.handleTeleport();

        // (what the last map hasn't sent yet: the client isn't told again)
        const waiting = p.map.entities.broadcaster.packetsToKeep(p.id);
        p.map.entities.removePlayer(p, false);
        p.setMap(map);
        const { x, y } = at;
        map.entities.addPlayer(p);
        map.entities.broadcaster.addPackets(p.id, waiting);
        p.setPosition(x, y);
        p.forceStop();
    }

    _arriveOnMap(mapId, portalId) {
        const p = this.player;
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
        p.quests.claimChapters();
        p.quests.sendNpcQuestState(true);
        if (p.rejoined) p.sendRejoinState();
        // (the login says how much health they have, but not that it isn't all)
        else if (p.enteredHurt) p.sendPlayer(new Messages.StatInfo(p));
        p.enteredHurt = false;

        this._sendTeleportMap(mapId, 2, portalId);
        Tutorial.welcome(p);
    }
}

export default MovementHandler;
