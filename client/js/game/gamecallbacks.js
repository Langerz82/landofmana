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

// Mixin extracted from game.js: Server-driven setup callbacks: version/world-ready handshake, player load, and the big addPlayerCallbacks() event wiring.
// Applied onto Game.prototype via install*(...) call in game.js; not a standalone class.
import config from '../config.js';
import GameClient from '../gameclient/gameclient.js';
import ClientCallbacks from '../clientcallback/clientcallbacks.js';
import NpcMove from '../entity/npcmove.js';
import NpcStatic from '../entity/npcstatic.js';
import Node from '../entity/node.js';
import { G_TILESIZE, G_MOVE_DELAY } from '../constants.js';
import { setPlayerName } from '../quest.js';
import { game } from '../context.js';
import lang from '../data/langdata.js';
import log from '../log.js';

export function installGameCallbacks(proto) {
    proto.onVersionGame = function (data) {
        this.versionChecked = true;
        const version = Number(data[0]);

        const local_version = Number(config.build.version);
        log.info('config.build.version=' + local_version);
        if (version !== local_version) {
            this.jqContainer.addClass('error');
            let errmsg =
                'Please download the new version of Land Of Mana.<br/>';

            const updatePage = config.updatePage();
            if (!game.isDesktop && updatePage) {
                errmsg +=
                    '<br/>For mobile see: <a href="' +
                    updatePage +
                    '" target="_self">UPDATE LINK</a> or search Google play for "Land of Mana".';
            } else {
                errmsg +=
                    '<br/>For most browsers press Ctrl+F5 to reload the game cache files.';
            }
            game.clienterror_callback(errmsg);
            if (!game.isDesktop && updatePage)
                window.location.replace(updatePage);
        }
    };

    proto.onWorldReady = function (data) {
        const username = data[0];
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

        game.client.callbacks = new ClientCallbacks(game.client);
        game.client.setHandlers();

        game.client.connect(url, [playername, hash]);
    };

    proto.onPlayerLoad = function (player) {
        log.info('Received player ID from server : ' + player.id);

        // FIX: this setInterval's handle was never stored, so if onPlayerLoad() ever fires
        // more than once in a session (e.g. reconnect) each call added another interval that
        // was never cleared - a growing set of duplicate "who request" pings running forever.
        // Store the handle and clear any previous one before creating a new one.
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

        game.app.initPlayerBar();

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

        //Welcome message
        game.chathandler.show();

        game.gamestart_callback();

        if (game.hasNeverStarted) {
            game.start();
        }

        player.attackTime = game.currentTime;

        // START TUTORIAL SHOW CODE.
        // New players get a few chat tips pointing them at Guide Aria, whose
        // quests teach the rest (the server sends those tips as WC_NOTIFY
        // group "TUTORIAL" -- gameserver tutorial.js). Levels start at 1
        // (Types.getLevel), so the old `level === 0` check never showed
        // anything.
        // Only for a brand-new character (no exp yet, checked now, before the
        // tips' delay), so they don't come back on every login. Each tip shows
        // in the alert box too (gameui.js showTutorialTip), one at a time.
        const exp = player.stats && player.stats.exp;
        const brandNew = !!exp && (Number(exp.base) || 0) === 0;
        if (brandNew) {
            const tutKeys = ['TUTORIAL_WELCOME', 'TUTORIAL_1', 'TUTORIAL_TALK'];
            // Kept so talking to the beginner NPC can cancel the ones not shown
            // yet (gameui.js onTalkTo).
            game.tutorialTipTimers = tutKeys.map(function (key, i) {
                return setTimeout(function () {
                    game.showTutorialTip(key, true);
                }, 3000 + 6000 * i);
            });
        }
    };

    proto.addPlayerCallbacks = function (player) {
        const self = this;

        self.player = player;

        self.player.onStartPathing(function (path) {
            // Moving away closes any shop/bank window (see
            // closeServiceWindows() in gameinteractiontarget.js).
            self.closeServiceWindows();
            const i = path.length - 1,
                x = path[i][0],
                y = path[i][1];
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

        self.player.onBeforeMove(function () {});

        self.player.onBeforeStep(function () {});

        self.player.onStep(function () {});

        self.player.onMoveStop(function () {
            const p = self.player;
            log.info('player.onMoveStop');

            // FIX: this fires whenever movement.stop() runs, including when a manual
            // key-move step gets blocked (e.g. bumping into an adjacent entity). p.keyMove
            // is still true at this point (user.js's forceStop() override only clears it
            // *after* calling _forceStop(), which is what triggers this callback). Without
            // this check, turning toward a different adjacent entity via movement keys got
            // silently reverted every tick by snapping orientation back to the old target,
            // making it look like the player's facing was permanently locked onto it.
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

        // FIX (var cleanup): callbacks registered earlier in this method (onKeyMove,
        // onStopPathing) reference checkTeleport before this declaration textually, but they
        // only actually run later in response to player events - by then this line has
        // already executed, so const is safe despite the forward reference.
        const checkTeleport = function (p, x, y) {
            // FIX: landing tile of a teleport can itself sit on (or inside) another
            // door's area -- either the same door you just left (same-map teleport
            // whose destination re-enters its own trigger area) or a genuinely
            // different one placed nearby by map design. p.forceStop() -- called
            // multiple times over the course of a teleport's status 0->2 handshake --
            // calls key_move_callback(0) (user.js's forceStop() override), which
            // re-enters this exact function via onKeyMove. That meant simply arriving
            // on a door tile via teleport could immediately re-trigger another
            // teleport before the player ever took a real movement action.
            //
            // This used to be a one-shot flag (checked and cleared right here), on
            // the assumption that only one spurious re-entry could happen. It can't
            // be one-shot: entitymoving.js's stop() (reached via forceStop() ->
            // _forceStop()) unconditionally clears p.freeze as part of what it does,
            // so even setting p.freeze = true right before teleporting only survives
            // the *first* of status===1's two forceStop() calls -- that call's own
            // stop() clears freeze again before the second call runs, so freeze can
            // never be relied on to stay true across multiple forceStop() calls
            // within a single transition. suppressTeleportCheck itself isn't touched
            // by forceStop()/stop() at all, so instead of clearing it after the first
            // read, leave it true here and let it block every spurious re-entry for
            // the whole transition -- it's only cleared explicitly once the
            // transition truly finishes (clientcallbacks.js's fnReady, alongside
            // p.freeze = false). A genuine subsequent player movement, which only
            // happens after that point, is unaffected.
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
            // FIX: was gated on !p.hasTarget(), so stopping on a door/portal tile while
            // targeting something (e.g. a mob) silently skipped the teleport. Door tile
            // position is what should matter here, not target state.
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

                // FIX: this was the missing piece -- suppressTeleportCheck was
                // checked at the top of this function and cleared in
                // clientcallbacks.js's fnReady, but nothing ever set it true, so
                // the guard never actually engaged. Every forceStop() call during
                // the status 0->2 handshake could re-enter checkTeleport via
                // onKeyMove, and landing on/near another door (a mirrored teleport
                // pair, or a door whose destination re-enters its own trigger area)
                // fired a second real teleport before the first one finished,
                // producing the infinite back-and-forth loop.
                p.suppressTeleportCheck = true;

                // FIX: if the player was still holding/turning a movement key at the
                // exact moment they stepped onto this door, user.js's move() can have
                // queued a direction into p.stopKeyMove (a number, not the plain
                // `true` a release sets) for forceStop() to resume once the in-flight
                // tile-step finishes aligning. forceStop() (called repeatedly over the
                // teleport's status 0->2 handshake) reads that queued orientation and
                // hands it to scheduleMoveRetry(), which arms a setTimeout that calls
                // move() again completely on its own, no further key press involved.
                // That timeout doesn't know a teleport happened -- it fires later,
                // after the player has already been relocated to the destination tile,
                // and blindly resumes walking in whatever direction was queued
                // *before* the teleport. If that direction happens to walk the player
                // onto another door (easy to hit by accident when two teleport tiles
                // are placed to mirror each other), checkTeleport fires again for real
                // with no suppression window active by then, teleporting again with no
                // player input -- exactly the automatic back-and-forth being reported.
                // Whatever movement was queued before the teleport has no meaning once
                // the player's position has been replaced by the teleport itself, so
                // cancel the pending retry and drop the queued direction here.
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

        // Doors used to be checked only when the player stopped (key released, or the end of a
        // click-to-move path), so a long walk could cross a door without using it: a path running over a
        // door tile, or walking with the key held over one. This runs every time the local player reaches
        // the centre of a tile while moving (updater/updatermovement.js). On a click-to-move path, a door
        // that would fire ends the path on its tile first: that tells the server where the player stopped
        // (so its "player is at the door" check holds) and the path doesn't carry on after the teleport.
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

            // FIX: checkTeleport used to run only after this hasTarget() block, but that
            // block returns early when the player has a target - so stopping on a door
            // tile while targeting something (e.g. a mob) never triggered the teleport.
            // Run it first so doors/portals always fire on stop, regardless of target.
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
            const included = [];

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

            p.skillHandler.clear();

            p.forceStop();
            p.setSprite(self.sprites['death']);

            p.animate('death', 150, 1, function () {
                log.info(self.playerId + ' was removed');

                p.isDead = true;
                self.updateCameraEntity(p.id, null);

                setTimeout(function () {
                    self.playerdeath_callback();
                }, 1000);
            });

            self.audioManager.fadeOutCurrentMusic();
            self.audioManager.playSound('death');
        });

        self.player.onHasMoved(function (player) {});
    };

    proto.connected = function (server) {
        const self = this;

        if (this.hasServerPlayer) {
            if (this.client.connectgame_callback) {
                this.client.connectgame_callback();
            }
            return;
        }

        this.client.connection.send('startgame,' + server);
        this.hasServerPlayer = true;
    };
}
