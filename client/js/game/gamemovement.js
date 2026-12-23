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

// Mixin extracted from game.js: Pathfinding and movement: findPath, moveCharacter/isOverlapping, teleportMaps, makePlayerGoTo/GoToItem, clickMoveTo.
// Applied onto Game.prototype via install*(...) call in game.js; not a standalone class.
import Player from '../entity/player/player.js';
import GameMap from '../map/map.js';
import { G_TILESIZE } from '../constants.js';
import Types from '../../shared/js/gametypes.js';
import log from '../log.js';

export function installGameMovement(proto) {
    proto.teleportMaps = function (mapIndex, x, y, portalId) {
        const self = this;

        // a destination of 0 is a real coordinate (a warp to tile 0): only a missing one means "none"
        x = x === undefined || x === null ? -1 : x;
        y = y === undefined || y === null ? -1 : y;
        if (typeof portalId === 'undefined') portalId = -1;

        // A map index the map list doesn't have (game.js flattenMapList) has no map to load.
        if (Object.keys(this.mapList.maps).length > 0 && !this.mapList.maps[mapIndex]) return;

        // The player is frozen (p.freeze) from here until the teleport is complete: the destination map
        // has loaded and the player stands on it. mapStatus stays below 2 until then (clientcallbacksmap.js
        // sets it to 2 only once the player is placed, or when the server refuses the teleport), and while
        // it is below 2 the player's freeze can't be cleared by a stop (playerlocalmovement.js's stop()).
        // Movement input and click-to-move are ignored meanwhile (playerlocalmovement.js's move(),
        // gameinteractioninput.js's click(), makePlayerGoTo() below), and the updater doesn't move a
        // frozen player.
        this.mapStatus = 0;
        this.freezeForTeleport();

        if (this.currentMap) {
            this.prevMap = this.currentMap;
            if (mapIndex === this.currentMap.mapIndex) {
                this.mapStatus = 0;
                self.client.sendTeleportMap([mapIndex, 0, x, y, portalId]);
                return;
            }

            this.currentMap = null;
        }

        log.info('teleportMaps');
        this.mapStatus = 0;
        // map/mapcamera.js's render-grid/camera methods are merged onto
        // GameMap.prototype, so this is the whole map object.
        this.currentMap = new GameMap(
            this,
            mapIndex,
            this.mapList.maps[mapIndex]
        );

        this.currentMap.ready(function () {
            self.client.sendTeleportMap([mapIndex, 0, x, y, portalId]);
        });
    };

    // Freeze the player for a teleport (mapStatus is already below 2): stop them where they are, which also
    // sends the server their final position before the teleport request, and drop any queued key movement.
    // Also used when the server starts a map change itself (status 1).
    proto.freezeForTeleport = function () {
        const p = this.player;
        if (!p) return;
        p.freeze = true;
        clearTimeout(p.moveRetryTimeout);
        p.moveOrientation = 0;
        if (p.isMovingPath() || p.movement.inProgress || p.keyMove) p.forceStop();
        p.keyMove = false;
        p.stopKeyMove = false;
        p.freeze = true;
    };

    // True while a teleport is under way: the player is frozen and the destination isn't loaded yet.
    proto.isTeleporting = function () {
        return !!(this.player && this.player.freeze && this.mapStatus < 2);
    };

    // A stun just began or ended on `entity` (renderer/skillfx.js).
    proto.onStunChange = function (entity) {
        const p = this.player;
        if (entity !== p) {
            // The server has stopped another player where its last move message
            // says. Monsters keep their path, and carry on along it afterwards.
            if (entity.isStunned && entity instanceof Player && (entity.isMoving() || entity.isMovingPath())) {
                clearTimeout(entity.moving_callback);
                entity.moving_callback = null;
                entity.forceStop();
                if (entity.ex >= 0 && entity.ey >= 0) entity.setPosition(entity.ex, entity.ey);
            }
            return;
        }
        if (p.isStunned) {
            // A direction still held down is walked again when it wears off.
            const held = p.moveOrientation;
            clearTimeout(p.moveRetryTimeout);
            p.forceStop();
            p.moveOrientation = held;
        } else if (p.moveOrientation) p.move(p.moveOrientation, true);
    };

    proto.teleportFromTown = function (player) {};

    /**
     * Moves the current player to a given target location.
     */
    proto.makePlayerGoTo = function (x, y) {
        if (this.isTeleporting()) return;
        this.player.go(x, y);
    };

    /**
     * Moves the current player towards a specific item.
     */
    proto.makePlayerGoToItem = function (item) {
        const p = this.player;
        if (!item) return;
        if (!p.isNextTooEntity(item)) {
            p.follow(item);
        } else {
            this.client.sendLootMove(item);
        }
    };

    /**
     * Simplified findPath using AStar directly.
     * Allows exact start/end positions. Ensures path is axis-aligned (no diagonals).
     */
    proto.findPath = function (character, x, y, ignoreList, includeList) {
        const ts = G_TILESIZE;
        const self = this;

        const mc = this.currentMap;
        if (!mc || !mc.gridReady || this.mapStatus < 2) return null;

        log.info('PATHFINDER CODE - simplified AStar');

        if (!this.pathfinder || !character) {
            // FIX: was unconditionally reading character.id even in the !character branch
            // this exists to guard against, throwing a TypeError instead of logging cleanly
            log.error(
                'game.findPath - Error while finding the path to ' +
                    x +
                    ', ' +
                    y +
                    ' for ' +
                    (character ? character.id : 'unknown')
            );
            return null;
        }

        const grid = this.currentMap.collision;
        if (!grid) {
            console.error('game.js findPath: grid not ready for pathing.');
            return null;
        }

        // Exact world positions
        const start = [character.x, character.y];
        const end = [x, y];

        // Check if start or end is colliding
        if (mc.isColliding(character.x, character.y)) {
            log.info('pathfind - isColliding start.');
            return null;
        }
        if (mc.isCollidingPoint(x, y)) {
            log.info('pathfind - isColliding end.');
            return null;
        }

        const pS = [start[0] / ts, start[1] / ts];
        const pE = [end[0] / ts, end[1] / ts];

        log.info('game.findPath - pS:', pS, 'pE:', pE);

        // Bounds check
        const lx = grid[0].length;
        const ly = grid.length;
        if (
            pS[0] < 0 ||
            pS[0] >= lx ||
            pS[1] < 0 ||
            pS[1] >= ly ||
            pE[0] < 0 ||
            pE[0] >= lx ||
            pE[1] < 0 ||
            pE[1] >= ly
        ) {
            log.error(
                'game.findPath - path coordinates outside of dimensions.'
            );
            return null;
        }

        // Grid coords for AStar (integer)
        const fpS = [Math.floor(pS[0]), Math.floor(pS[1])];
        const fpE = [Math.floor(pE[0]), Math.floor(pE[1])];

        // Apply ignore/include lists if provided (support for entities)
        if (ignoreList || includeList) {
            // Note: current Pathfinder methods modify grid in place - clone if needed for safety
            this.pathfinder.applyIgnoreList_(grid, true); // temporarily mark as walkable
            this.pathfinder.applyIncludeList_(grid, true);
        }

        let gridExtra = Math.max(
            Math.abs(fpS[0] - fpE[0]),
            Math.abs(fpS[1] - fpE[1])
        );
        gridExtra = Math.max(3, gridExtra);

        const shortGrid = this.pathfinder.getShortGrid(grid, pS, pE, gridExtra);
        const sgrid = shortGrid.crop;
        const spS = shortGrid.substart;
        const spE = shortGrid.subend;
        const fspS = [Math.floor(spS[0]), Math.floor(spS[1])];
        const fspE = [Math.floor(spE[0]), Math.floor(spE[1])];
        let path = null;
        let longPath = false;
        // findDirectPath() returns tile coords (converted via tile centres
        // below); the A* paths are already exact decimal grid coords.
        let gridPathExact = false;

        // FIX: missing var - was an implicit global
        let gridPath = this.pathfinder.findDirectPath(sgrid, fspS, fspE);

        if (!gridPath) {
            log.info('game.findPath - using short path finder.');
            gridPath = this.pathfinder.findShortPath(
                sgrid,
                shortGrid.minX,
                shortGrid.minY,
                spS,
                spE
            );
            gridPathExact = !!gridPath;
            if (gridPath)
                // FIX: logged `path`, which is still null at this point (`path` isn't assigned
                // until the long-path fallback branch further below) - should log `gridPath`,
                // the value just computed by the short-path finder above.
                log.info(
                    'game.findPath - validpath-mp4:' + JSON.stringify(gridPath)
                );
        }

        if (!gridPath) {
            log.info('game.findPath - using long path finder.');
            path = this.pathfinder.findPath(grid, pS, pE, false);
            // FIX: checked the still-falsy `gridPath` instead of the just-computed `path`, and never wrote the
            // result back to `gridPath` - the long-path fallback branch never ran and its result was discarded,
            // so any destination that needed the long path finder was reported as unreachable.
            if (path) {
                gridPath = path;
                gridPathExact = true;
                longPath = true;
                shortGrid.minX = 0;
                shortGrid.minY = 0;
                log.info(
                    'game.findPath - validpath-mp5:' + JSON.stringify(path)
                );
            }
        }

        // Use AStar

        // Restore grid if we modified it
        if (ignoreList || includeList) {
            this.pathfinder.clearIgnoreList(grid);
            this.pathfinder.clearIncludeList(grid);
        }

        if (!gridPath || gridPath.length < 1) {
            log.info('No path found with AStar');
            return null;
        }

        // Convert grid path to world coordinates (tile centers initially)
        const centre = gridPathExact ? 0 : 0.5;
        let realpath = gridPath.map((node) => [
            (shortGrid.minX + node[0] + centre) * ts,
            (shortGrid.minY + node[1] + centre) * ts
        ]);

        // Force exact start and end positions
        realpath[0] = start;
        realpath[realpath.length - 1] = end;

        // Ensure axis-aligned (no diagonal jumps)
        realpath = this.pathfinder._fixDiagonalJumps(realpath, start, end);

        // Clean up unnecessary nodes
        realpath = this.pathfinder.dropUneededNodes(realpath);

        // Off-centre start/end: if the entity's box would hit a wall beside
        // the first/last leg, take the same route along tile centres instead.
        if (!this.pathfinder.boxClear(mc, realpath)) {
            const centred = this.pathfinder.centredPath(realpath);
            if (this.pathfinder.boxClear(mc, centred)) realpath = centred;
        }

        // Final validation
        if (!this.pathfinder.isValidPath(realpath)) {
            console.error('Generated path failed validation');
            character.forceStop();
            return null;
        }

        log.info('Final simplified realPath:', realpath);
        return realpath;
    };

    /**
     * Moves the player one space, if possible
     */
    proto.moveCharacter = function (char, x, y, skipOverlap, skipGridCheck) {
        skipOverlap = skipOverlap || false;
        skipGridCheck = skipGridCheck || false;

        const o = char.orientation;
        if (o === Types.Orientations.NONE) return false;

        if (this.currentMap.isColliding(x, y)) {
            return false;
        }

        if (char instanceof Player) {
            const block = char.holdingBlock;
            const tile = char.nextTile(x, y);
            if (block && this.currentMap.isColliding(tile[0], tile[1]))
                return false;
        }

        if (!skipOverlap && this.isOverlapping(char, x, y)) {
            return false;
        }

        // This chunk of code makes sure character move into the grid.
        if (!skipGridCheck) {
            const midTile = G_TILESIZE >> 1;
            const mx = x % G_TILESIZE;
            const my = y % G_TILESIZE;
            const check = o === 1 || o === 2 ? my === midTile : mx === midTile;
            if (char.stopKeyMove && check) {
                char.setPosition(x, y);
                return false;
            }
        }

        return true;
    };

    proto.isOverlapping = function (entity, x, y) {
        // ADMIN: an admin walks through mobs, NPCs, nodes and everything
        // else (map collisions still apply)
        if (this.adminMode && entity === this.player) return false;
        const entities = this.camera.entities;

        for (let k in entities) {
            const entity2 = entities[k];
            if (entity2 instanceof Player) continue;
            if (entity instanceof Player && entity.holdingBlock === entity2)
                continue;
            if (!entity2 || entity === entity2) continue;
            if (entity2.isDead || entity2.isDying) continue;

            if (
                !entity2.isWithinDist(entity.x, entity.y, G_TILESIZE - 1) &&
                entity2.isWithinDist(x, y, G_TILESIZE - 1)
            )
                return true;
        }
        return false;
    };

    proto.clickMoveTo = function (px, py) {
        log.info('makePlayerGoTo');

        const p = this.player;
        px = (Math.floor(px / G_TILESIZE) + 0.5) * G_TILESIZE;
        py = (Math.floor(py / G_TILESIZE) + 0.5) * G_TILESIZE;

        const colliding = this.currentMap.isCollidingPoint(px, py);
        if (colliding) {
            const spots = p.getSortedTilesAround(px, py);
            for (const node of spots) {
                if (!this.currentMap.isCollidingPoint(node.x, node.y)) {
                    this.makePlayerGoTo(node.x, node.y);
                    return;
                }
            }
        } else {
            this.makePlayerGoTo(px, py);
        }
    };
}
