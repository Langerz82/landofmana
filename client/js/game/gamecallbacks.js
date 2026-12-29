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

// Server-driven setup callbacks: version/world-ready handshake, player load, and the big
// addPlayerCallbacks() event wiring. Added to Game.prototype by game.js.
import GameClient from '../gameclient/gameclient.js';
import NpcMove from '../entity/npcmove.js';
import NpcStatic from '../entity/npcstatic.js';
import Node from '../entity/node.js';
import { G_TILESIZE, G_MOVE_DELAY } from '../constants.js';
import { setPlayerName } from '../quest/quest.js';
import { game } from '../context.js';
import lang from '../data/langdata.js';
import log from '../log.js';

export function installGameCallbacks(proto) {
    proto.onWorldReady = function (data) {
        // data[0]: the username
        const playername = data[1];
        const hash = data[2];
        const protocol = data[3];
        const host = data[4];
        const port = data[5];

        const url = protocol + '://' + host + ':' + port + '/';

        // %player_name% in quest dialogue (quest.js fillText).
        setPlayerName(playername);

        // Game Client takes over the processing of Messages.
        game.client = new GameClient();
        game.client.connect(url, playername, hash);
    };

    proto.onPlayerLoad = function (player) {
        log.info('Received player ID from server : ' + player.id);

        // onPlayerLoad() runs again after a reconnect.
        if (this.zoneCheckInterval) clearInterval(this.zoneCheckInterval);

        // Make zoning possible.
        this.zoneCheckInterval = setInterval(function () {
            if (
                game.mapStatus >= 2 &&
                !player.isMoving() &&
                player.canObserve(game.currentTime)
            ) {
                game.client.sendWhoRequest();

                player.observeTimer.lastTime = game.currentTime;
            }
        }, player.moveSpeed * 4);

        game.renderer.initPIXI();

        game.app.bars.showLook();

        game.updateBars();
        game.updateExpBar();

        log.info('onWelcome');

        this.jqValidationSummary.text('Loading Map..');

        // TODO - Maybe this is better in main or app class as html.
        if (this.jqPlayerWindow.is(':visible')) {
            this.jqIntro.hide();
            this.jqContainer.fadeIn(1000);
        }

        // Enter the world on the map WC_PLAYER named (onPlayer set player.mapIndex): the one they
        // left the game on, or the server's start map (gameserver config.json "start_map").
        game.teleportMaps(player.mapIndex);

        game.gamestart_callback();

        if (game.hasNeverStarted) {
            game.start();
        }

        player.attackTime = game.currentTime;
    };

    proto.addPlayerCallbacks = function (player) {
        const self = this;

        self.player = player;

        self.player.onStartPathing(function (path) {
            // Moving away closes any shop/bank window (see
            // closeServiceWindows() in gameinteractiontarget.js).
            self.closeServiceWindows();
        });

        self.player.onKeyMove(function (sentMove) {
            const p = self.player;
            if (sentMove) self.closeServiceWindows();
            if (!sentMove && !p.freeze) {
                checkTeleport(p, p.x, p.y);
            }

            p.sendMove(sentMove ? 1 : 0);
            //f (p.sentMoving !== sentMove) {
            //}
        });


        self.player.onMoveStop(function () {
            const p = self.player;
            log.info('player.onMoveStop');

            // movement.stop() also ends up here when a key-move step is blocked by a neighbour.
            // Facing the target then would undo the player's turn on every tick.
            if (p.keyMove) {
                log.info(
                    'onMoveStop - blocked key move, keeping player-chosen orientation.'
                );
                return;
            }

            // Turned to face another enemy next to the player while fighting
            // one next to it: switch to that one instead of turning back.
            // Facing an NPC / node instead: keep facing it and stop attacking,
            // so the interact key talks to it / harvests it.
            const faced = self.facedSwitchTarget();
            if (faced) {
                if (self.isAttackableEntity(faced)) {
                    p.setTarget(faced);
                    self.scheduleAttackRetry(0);
                } else {
                    clearTimeout(p.attackInterval);
                }
                return;
            }

            if (p.hasTarget() && p.canReachTarget()) p.lookAtEntity(p.target);
            else {
                log.info('onMoveStop - NO TARGET!');
            }
        });

        self.player.onAbortPathing(function (path, x, y) {
            const p = self.player;
            if (!p.isStunned) self.client.sendMoveEntity(p, 2);
        });

        // The callbacks above use this, but only run later.
        const checkTeleport = function (p, x, y) {
            // Arriving by teleport can put the player on a door (the same one's area, or another
            // placed nearby), and the forceStop() calls while the teleport completes come back here
            // through onKeyMove. suppressTeleportCheck blocks those until the teleport is over:
            // it's set below and cleared by fnReady (clientcallbacksmap.js). p.freeze can't do
            // this, because stop() clears it.
            if (p.suppressTeleportCheck || p.isStunned || self.isTeleporting()) {
                return;
            }
            // a door the server just refused (status -1) isn't retried until the player steps off it
            if (p.refusedDoorAt) {
                if (p.refusedDoorAt.x === p.x && p.refusedDoorAt.y === p.y) return;
                p.refusedDoorAt = null;
            }

            // A door fires only when the player stands exactly on its tile (the tile centre), not while
            // they are part-way onto it or off it. getDoor() alone matched as soon as the player's centre
            // point was inside the door's 16x16 box, so a move cut short half-way between two tiles (walking
            // into a mob, an attack starting, a click path being interrupted) could fire the door up to 7px
            // before the player reached it. Key and path movement always end a step on a tile centre, so a
            // door the player really walks onto still fires there (checkTeleportOnStep() too).
            const half = G_TILESIZE >> 1;
            if (p.x % G_TILESIZE !== half || p.y % G_TILESIZE !== half) return;

            // getDoor()/doors live directly on `currentMap` (map/mapobjects.js) -
            // it's a plain Map instance now (map/mapcamera.js's own render-grid/
            // camera logic is merged onto Map.prototype, see its own header
            // comment). No getMap(0)/null-map guard needed: `doors` defaults to an
            // empty array until the map's own data has loaded (see map.js's
            // constructor), so getDoor() naturally returns undefined - same
            // "no map loaded yet means no door" behavior the old guard existed for.
            const dest = self.currentMap.getDoor(p);
            // Arrival-door guard (set when a teleport finishes, clientcallbacksmap.js): the door the
            // player was teleported onto doesn't fire while they still face the way the teleport
            // turned them. It fires again once they turn; leaving it clears the guard for good.
            const guard = p.arrivalDoorGuard;
            if (guard) {
                if (dest === guard.door && (guard.untilRelease || p.orientation === guard.orientation)) return;
                if (dest !== guard.door) p.arrivalDoorGuard = null;
            }
            // An edge door between split map sections only takes the player across when they face the way it
            // leads (its orientation: up on a north edge, down on a south edge). Walking along the edge row, or
            // standing on it facing elsewhere, doesn't cross.
            if (dest && dest.rel && p.orientation !== dest.orientation) return;
            // Whether or not there's a target: only the door matters.
            if (dest) {
                // Door Level Requirements.
                let msg;
                let notification;
                // The door's minimum and/or maximum level (both ends
                // allowed), checked the same way as the server. Texts from
                // lang.json: TELEPORT_LEVEL_{MIN,MAX,REQUIRED}_BUBBLE over the
                // player, and in the chat log TELEPORT_LEVEL_{MIN,MAX,REQUIRED}
                // -- the same message the server sends when it refuses a door.
                // REQUIRED (the full range) when the door has both limits.
                const level = self.player.level;
                const tooLow = dest.minLevel && level < dest.minLevel;
                const tooHigh = dest.hasMaxLevel && level > dest.maxLevel;
                if (tooLow || tooHigh) {
                    const langFormat = (key, args) =>
                        lang.data[key] ? lang.data[key].format(args) : key;
                    let key, args;
                    if (dest.minLevel && dest.hasMaxLevel) {
                        key = 'TELEPORT_LEVEL_REQUIRED';
                        args = [dest.minLevel, dest.maxLevel];
                    } else if (tooLow) {
                        key = 'TELEPORT_LEVEL_MIN';
                        args = [dest.minLevel];
                    } else {
                        key = 'TELEPORT_LEVEL_MAX';
                        args = [dest.maxLevel];
                    }
                    msg = langFormat(key + '_BUBBLE', args);
                    notification = langFormat(key, args);
                }

                if (msg) {
                    // Treat it like a door the server refused: not checked
                    // again until the player steps off it. checkTeleport()
                    // runs several times while standing on a door (stop,
                    // path end, key release...), and each run used to show
                    // the bubble and add the chat line again.
                    p.refusedDoorAt = { x: p.x, y: p.y };
                    self.bubbleManager.create(self.player, msg);
                    self.chathandler.addGameNotification(
                        'Notification',
                        notification
                    );
                    return;
                }

                p.setOrientation(dest.orientation);

                p.buttonMoving = false;
                // suppressTeleportCheck (checked/cleared at the top of this function)
                // is the mechanism that actually prevents re-entry -- see the comment
                // up there for why it has to stay true across the whole transition
                // instead of being one-shot. freeze is set here too, but that's for
                // its own job of blocking real player movement input
                // (updater.js/onKeyMove) during the transition, not for gating
                // checkTeleport re-entry.
                p.freeze = true;

                // See the check at the top of this function.
                p.suppressTeleportCheck = true;

                // A direction queued in p.stopKeyMove, or a move retry already waiting, belongs to
                // the place the player is leaving. Left alone it would walk them on at the other
                // side - possibly straight into another door, and back.
                clearTimeout(p.moveRetryTimeout);
                p.stopKeyMove = false;

                self.teleportMaps(dest.tmap, dest.tx, dest.ty, dest.id);

                if (dest.portal) {
                    self.audioManager.playSound('teleport');
                }
            }
        };

        // Would the door the player stands on fire now? (the same rules checkTeleport applies)
        const doorWouldFire = function (p, door) {
            if (p.refusedDoorAt && p.refusedDoorAt.x === p.x && p.refusedDoorAt.y === p.y) return false;
            const guard = p.arrivalDoorGuard;
            if (guard && guard.door === door && (guard.untilRelease || p.orientation === guard.orientation))
                return false;
            if (door.minLevel && p.level < door.minLevel) return false;
            if (door.hasMaxLevel && p.level > door.maxLevel) return false;
            if (door.rel && p.orientation !== door.orientation) return false;
            return true;
        };

        // Runs every time the local player reaches the centre of a tile while moving
        // (updater/updatermovement.js), so a long walk can't cross a door without using it. On a
        // click-to-move path, a door that would fire ends the path on its tile first: that tells
        // the server where the player stopped (so its "player is at the door" check holds) and the
        // path doesn't carry on after the teleport.
        self.checkTeleportOnStep = function () {
            const p = self.player;
            if (!p || p.freeze || p.suppressTeleportCheck || p.isDead || !self.currentMap) return;
            const half = G_TILESIZE >> 1;
            if (p.x % G_TILESIZE !== half || p.y % G_TILESIZE !== half) return;
            const door = self.currentMap.getDoor(p);
            if (door && p.isMovingPath() && doorWouldFire(p, door)) {
                // ends the path here; at the path's last tile its stop callback runs checkTeleport itself
                p.stopPath();
            }
            checkTeleport(p, p.x, p.y);
        };

        self.player.onStopPathing(function (x, y) {
            const p = self.player;
            log.info('onStopPathing');

            if (p.isDead) return;

            log.info('onStopPathing - 1');

            // Before the target check below, which returns early: doors work with a target too.
            checkTeleport(p, x, y);

            if (p.hasTarget()) {
                p.lookAtEntity(p.target);
                self.makePlayerInteractNextTo();
            }

            log.info('onStopPathing - 2');

            if (p.target instanceof NpcStatic || p.target instanceof NpcMove) {
                self.makeNpcTalk(p.target);
            } else if (
                p.target instanceof Node &&
                p.target.kind === Node.CHEST_KIND
            ) {
                // Chests are Nodes (Node.CHEST_KIND) opened the same way
                // ore/tree nodes are harvested -- reuse that flow instead
                // of the removed Chest-specific sendOpen().
                self.makePlayerHarvestEntity(p.target);
            }
        });

        self.player.onRequestPath(function (x, y) {
            const p = self.player;
            const ignored = [p]; // Always ignore self

            if (p.hasTarget() && !p.target.isDead) {
                ignored.push(p.target);
            }

            const path = self.findPath(p, x, y, ignored);

            if (path && path.length > 0) {
                const orientation = p.getOrientationTo([
                    path[1][0],
                    path[1][1]
                ]);
                p.setOrientation(orientation);
                self.client.sendMovePath(p, path.length, path);
                // Path packet sent; start walking it G_MOVE_DELAY later, about
                // when the server receives it (see updatePlayerPathMovement()).
                p.moveStartAt = Date.now() + G_MOVE_DELAY;
            }
            return path;
        });

        self.player.onDeath(function () {
            log.info(self.playerId + ' is dead');
            const p = self.player;
            const diedAt = performance.now(); // for the Respawn button's countdown

            p.skillHandler.clear();

            p.forceStop();
            p.setSprite(self.sprites['death']);

            p.animate('death', 150, 1, function () {
                log.info(self.playerId + ' was removed');

                p.isDead = true;
                self.updateCameraEntity(p.id, null);

                setTimeout(function () {
                    self.playerdeath_callback(diedAt);
                }, 1000);
            });

            self.audioManager.fadeOutCurrentMusic();
            self.audioManager.playSound('death');
        });
    };

}
