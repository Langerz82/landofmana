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


import { G_FRAME_INTERVAL, G_MAX_LATENCY, G_UPDATE_INTERVAL } from '../core/constants.js';

// Server-authoritative validation for player movement packets (CW_MOVE /
// CW_MOVEPATH).
//
// One rule: a reported position is accepted only if the player could have
// legally walked there from the last position the server accepted, in the
// server time that has passed since then.
//
//   Route:  the target must be walkable, and either on a straight,
//           collision-free, axis-aligned line from the last accepted
//           position (key movement), or on the click-to-move path the
//           server last accepted.
//   Timing: measured with the server's own clock only. The client's `time`
//           field is never used for validation (it is client-controlled).
//
// Timing uses a per-player movement clock (p.moveClock): the server time by
// which all distance accepted so far "should" have been walked. Each accepted
// move pushes it forward by how long that distance takes at the player's speed,
// and a move is rejected if that would put the clock more than G_MAX_LATENCY
// ahead of now. The clock is never allowed to lag more than G_MAX_LATENCY
// behind the previous accepted packet, so slack can't be banked or re-earned by
// spamming packets: sustained speed is capped at the real move speed, with a
// one-off burst of at most about twice the slack to absorb network jitter.
//
// The clock alone would let time spent standing still count as walking time, so
// a position may also only be that same burst ahead of where the server itself
// has walked the player to (maxLeadMs()).

// The latency slack is G_MAX_LATENCY (constants.js): config.json's
// "max_latency" in ms.

// SECURITY: how far (ms of walking) a reported position may be from where the
// server has walked the player to since the anchor. Without a limit a client
// could let the server walk it somewhere, loot or attack there, and then report
// never having left -- back where it started in an instant. An honest client is
// behind the server only by the time its stop took to arrive.
const MAX_REWIND_MS = 1000;

// The most the server's own walk ever catches up on after a stall
// (shared/js/transition.js).
const MAX_STALL_MS = 1000;

// SECURITY: how far (ms of walking) a reported position may be ahead of where
// the server has walked the player to. Without a limit a client could stand
// still for a few seconds, never say it started walking, and then report being
// that many seconds' walk away. An honest client says when it starts, so it is
// ahead only by the network jitter, by the update a walk starts in, and by the
// time since the server last moved anyone (longer when the process stalled).
function maxLeadMs(p, now) {
    const updater = p.map.updater;
    const sinceUpdate = updater ? Math.min(MAX_STALL_MS, Math.max(0, now - updater.time)) : 0;
    return 2 * G_MAX_LATENCY + 2 * G_UPDATE_INTERVAL + sinceUpdate;
}

// Pixels the server has walked the player along the route from the anchor.
function serverWalkedDistance(p, anchor) {
    const pathfinder = p.map.entities.pathfinder;
    if (anchor.path && pathfinder.isInPath(anchor.path, [p.x, p.y]))
        return pathfinder.getPathSubDistance(anchor.path, p.x, p.y);
    return Math.abs(p.x - anchor.x) + Math.abs(p.y - anchor.y);
}

// Pixels between the server's position and (x,y), not counting being further
// along the same route (maxLeadMs() limits that).
function serverPositionGap(p, anchor, x, y, dist) {
    const pathfinder = p.map.entities.pathfinder;
    const walked = serverWalkedDistance(p, anchor);
    if (anchor.path && pathfinder.isInPath(anchor.path, [p.x, p.y]))
        return Math.max(0, walked - dist);
    const gap = Math.abs(p.x - x) + Math.abs(p.y - y);
    return gap - Math.max(0, dist - walked);
}

// Resets the last-accepted position, e.g. after the server corrects
// (resetMove) or relocates (teleport/respawn) the player.
function getMoveAnchor(p, now) {
    if (!p.moveAnchor || p.moveAnchor.map !== p.map)
        p.setMoveAnchor(p.x, p.y, now);
    return p.moveAnchor;
}

// Pixel distance along a legal route from the anchor to (x,y), or -1 if
// there's no legal route.
function routeDistance(p, anchor, x, y) {
    const pathfinder = p.map.entities.pathfinder;

    if (anchor.path) {
        if (!pathfinder.isInPath(anchor.path, [x, y])) return -1;
        return pathfinder.getPathSubDistance(anchor.path, x, y);
    }

    if (anchor.x === x && anchor.y === y) return 0;

    const line = [
        [anchor.x, anchor.y],
        [x, y]
    ];
    if (!pathfinder.isValidPath(line)) return -1;
    if (!pathfinder.isValidGridPath(p.map.grid, line, true)) return -1;
    return Math.abs(x - anchor.x) + Math.abs(y - anchor.y);
}

// Validates a reported position. On success it becomes the new anchor and
// true is returned; on failure nothing changes and the caller corrects the
// player (once).
export function tryMoveTo(p, x, y, now = Date.now()) {
    if (p.mapStatus < 2) return false;
    if (p.freeze) return false; // stunned
    if (p.map.isColliding(x, y)) return false;

    const anchor = getMoveAnchor(p, now);
    const dist = routeDistance(p, anchor, x, y);
    if (dist < 0) return false;

    // Same speed the server's Transition moves this player at (ms per pixel,
    // set by setMoveRate() in shared/js/entitymoving/movingpath.js, includes MOVE_SPEED_SCALE).
    const msPerPixel =
        p.moveDelay > 0 ? p.moveDelay : G_FRAME_INTERVAL;
    const clock =
        Math.max(p.moveClock, anchor.at - G_MAX_LATENCY) +
        dist * msPerPixel;
    if (clock > now + G_MAX_LATENCY) return false;
    if ((dist - serverWalkedDistance(p, anchor)) * msPerPixel > maxLeadMs(p, now)) return false;
    if (serverPositionGap(p, anchor, x, y, dist) * msPerPixel > MAX_REWIND_MS) return false;

    p.moveAnchor = { map: p.map, x: x, y: y, path: null, at: now };
    p.moveClock = clock;
    return true;
}

// Validates a click-to-move path: it must be a legal grid path, and its
// first waypoint (the client's current position) must pass tryMoveTo().
// Later packets are then measured along this path.
export function tryStartPath(p, path, now = Date.now()) {
    const pathfinder = p.map.entities.pathfinder;
    if (!pathfinder.isValidPath(path)) return false;
    // SECURITY: whole pixels only. The server walks a path one pixel at a time
    // until it is exactly on each waypoint: it would never arrive at one like
    // 178.5, and keep walking, through walls and off the map.
    if (!path.every((node) => node.every(Number.isInteger))) return false;
    if (!pathfinder.isValidGridPath(p.map.grid, path, true)) return false;
    if (!tryMoveTo(p, path[0][0], path[0][1], now)) return false;

    p.moveAnchor.path = path;
    return true;
}
