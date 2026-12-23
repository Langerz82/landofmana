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

// Converted from AMD (define) + Class.extend to a native ES6 module/class.
// FIX: 'lib/pako.js' was neither loaded by a <script> tag nor imported, so `pako` was undefined
// and every gzipped ('2') server message (2048+ characters) was dropped. It's a UMD bundle that
// sets `window.pako`, so it's imported for its side effect, like lib/localforage.js in app.js.
// `BISON` (lib/bison.js) isn't loaded at all: it's only used if useBison is turned on.
/* global Types, Utils, log, pako, BISON, lang */
import Detect from '../detect.js';
import Player from '../entity/player/player.js';
import EntityFactory from '../entityfactory.js';
import Mob from '../entity/mob.js';
import Item from '../entity/item.js';
import MobData from '../data/mobdata.js';
import config from '../config.js';
import ChatHandler from '../chathandler/chathandler.js';
import Timer from '../timer.js';
import { sendHello as sendClientDataHello, onMessage as onClientData } from '../clientdata.js';
import '../lib/pako.js';

// GameClient's own behavior is split across these mixin modules for readability
// (gameclient.js had grown to ~662 lines). Each install* call below merges plain-
// function methods onto GameClient.prototype; they're not subclasses/separate
// instances, just GameClient's own methods living in separate files.
import { installGameClientCallbacks } from './gameclientcallbacks.js';
import { installGameClientSend } from './gameclientsend.js';

export default class GameClient {
    constructor() {
        const self = this;

        this.useBison = false;

        this.enable();

        this.jqContainer = $('#container');
        this.jqErrorWindowDetails = $('#errorwindow .errordetails');
        this.jqErrorWindow = $('#errorwindow');

        // Set by onError() below right before the server is known to close
        // this connection for a specific reason (every WC_ERROR the
        // gameserver currently sends -- "already logged in"/"user is
        // banned." -- is immediately followed by a disconnect; see
        // gameserver/js/user/worldhandler.js's handleLoginPlayer) -- see the
        // 'disconnect' handler below for how it's consumed.
        this.disconnectReason = null;

        this.handlers = {};

        this.onMessage = function (data) {
            // FIX: was console.warn'ing every inbound packet unconditionally (including
            // login-hash payloads) - switched to log.debug, which is already gated behind
            // the log level (see lib/log.js) so this is silent outside debug builds
            log.debug('recv: ' + data);
            const fnProcessMessage = function (message) {
                if (self.isListening) {
                    if (self.useBison) {
                        data = BISON.decode(message);
                    } else {
                        data = JSON.parse(message);
                    }
                    fnRecieveAction(data);
                }
            };
            const fnRecieveAction = function (data) {
                // FIX: same unconditional logging issue as onMessage above - use log.debug
                log.debug('recv: ' + data);
                if (data instanceof Array) {
                    if (data[0] instanceof Array) {
                        // Multiple actions received
                        self.receiveActionBatch(data);
                    } else {
                        // Only one action received
                        self.receiveAction(data);
                    }
                }
            };
            const method = data[0];
            if (method === '2') {
                const buffer = Utils._base64ToArrayBuffer(data.substr(1));
                try {
                    const message = pako.inflate(buffer, {
                        gzip: true,
                        to: 'string'
                    });
                    log.debug('message:' + message); // FIX: unconditional console.warn -> log.debug (see onMessage above)
                    fnProcessMessage(message);
                } catch (err) {
                    // FIX: was silently swallowed via console.log; surface via log.error so
                    // decompress failures are visible/gated the same way as other errors
                    log.error('Failed to decompress server message: ' + err);
                }
            } else if (method === '1') {
                const message = data.substr(1);
                fnProcessMessage(message);
            } else {
                const message = data.split(',');
                fnRecieveAction(message);
            }
        };
        log.info('Starting client/server handshake');
    }

    setHandlers() {
        this.handlers[Types.Messages.BI_SYNCTIME] = this.onSyncTime;
        this.handlers[Types.Messages.WC_AUCTIONOPEN] = this.auction_callback;
        this.handlers[Types.Messages.WC_CHANGEPOINTS] =
            this.change_points_callback;
        this.handlers[Types.Messages.WC_CHAT] = this.chat_callback;
        this.handlers[Types.Messages.WC_DAMAGE] = this.dmg_callback;
        // NOTE (packet-validation audit): `Types.Messages.WC_DESTROY` doesn't exist in
        // shared/js/gametypes.js's Messages enum (no server-side sender was found
        // either - grepped gameserver/js for WC_DESTROY/Messages.Destroy, no matches),
        // so this key is `undefined` and always was. `destroy_callback` is also never
        // assigned anywhere (no `client.onDestroy(...)` registration exists in
        // clientcallbacks.js), so this line is inert on both ends - not a live bug, just
        // vestigial dead wiring for a message type that was apparently removed (entity
        // removal is handled via WC_DESPAWN instead). Left in place rather than deleted
        // since there's no live caller to confirm it's safe to remove outright.
        this.handlers[Types.Messages.WC_DESTROY] = this.destroy_callback;
        this.handlers[Types.Messages.WC_GOLD] = this.gold_callback;
        this.handlers[Types.Messages.WC_ITEMSLOT] = this.itemslot_callback;
        this.handlers[Types.Messages.WC_ITEMLEVELUP] =
            this.itemlevelup_callback;
        this.handlers[Types.Messages.WC_STAT] = this.stat_callback;
        this.handlers[Types.Messages.WC_LEVELUP] = this.levelup_callback;
        this.handlers[Types.Messages.WC_DESPAWN] = this.despawn_callback;
        this.handlers[Types.Messages.WC_APPEARANCE] = this.appearance_callback;
        this.handlers[Types.Messages.WC_MOVE] = this.move_callback;
        this.handlers[Types.Messages.WC_MOVEPATH] = this.movepath_callback;
        this.handlers[Types.Messages.WC_NOTIFY] = this.notify_callback;
        this.handlers[Types.Messages.WC_QUEST] = this.quest_callback;
        this.handlers[Types.Messages.WC_ACHIEVEMENT] =
            this.achievement_callback;
        this.handlers[Types.Messages.WC_SKILL_CAST] = this.skillcast_callback;
        this.handlers[Types.Messages.WC_SKILLEFFECTS] =
            this.skilleffects_callback;
        this.handlers[Types.Messages.WC_SKILLLOAD] = this.skillLoad_callback;
        // FIX (packet-validation audit): this read Types.Messages.WC_SKILLXP, but the
        // shared enum (shared/js/gametypes.js) only defines WC_SKILL_XP (with an
        // underscore) = 332. WC_SKILLXP was undefined, so this line registered
        // skillxp_callback under this.handlers["undefined"] (computed-property access
        // stringifies an undefined key). Every real WC_SKILL_XP=332 packet from the
        // server then found nothing at this.handlers[332] and fell through to
        // receiveAction's "Unknown action" branch - skill-XP-gain packets were silently
        // dropped and skillxp_callback was never invoked from the network. Corrected to
        // match the real constant name.
        this.handlers[Types.Messages.WC_SKILL_XP] = this.skillxp_callback;
        this.handlers[Types.Messages.WC_SPAWN] = this.receiveSpawn;
        this.handlers[Types.Messages.WC_SPEECH] = this.speech_callback;
        this.handlers[Types.Messages.WC_STATINFO] = this.statInfo_callback;
        this.handlers[Types.Messages.WC_TELEPORT_MAP] =
            this.teleportmap_callback;
        this.handlers[Types.Messages.WC_BLOCK_MODIFY] = this.block_callback;
        this.handlers[Types.Messages.WC_PARTY] = this.party_callback;
        this.handlers[Types.Messages.WC_GUILD] = this.guild_callback;
        //					this.handlers[Types.Messages.WC_LOOKS] = this.looks_callback;
        this.handlers[Types.Messages.WC_PLAYERINFO] = this.playerinfo_callback;
        this.handlers[Types.Messages.WC_HARVEST] = this.harvest_callback;

        this.handlers[Types.Messages.WC_SET_SPRITE] = this.set_sprite_callback;
        this.handlers[Types.Messages.WC_SET_ANIMATION] =
            this.set_animation_callback;
        this.handlers[Types.Messages.WC_VERSION] = this.onVersion;
        // shared data / map updates pushed by the game server (clientdata.js)
        this.handlers[Types.Messages.WC_CLIENTDATA] = function (data) {
            onClientData(data);
        };
        // rankings (leaderboardhandler.js), set when the window opens
        this.handlers[Types.Messages.WC_LEADERBOARD] = function (data) {
            if (this.leaderboard_callback) this.leaderboard_callback(data);
        };
        // daily tasks (questhandler.js Daily tab)
        this.handlers[Types.Messages.WC_DAILY_TASKS] = function (data) {
            if (this.daily_tasks_callback) this.daily_tasks_callback(data);
        };
        this.handlers[Types.Messages.WC_PLAYER] = this.player_callback;
        this.handlers[Types.Messages.WC_ERROR] = this.onServerError;
    }

    connect(url, data) {
        const self = this;

        this.connection = io(url, {
            forceNew: true,
            reconnection: false,
            timeout: 10000,
            transports: ['websocket']
        });

        this.connection.on('connect', function () {
            log.info('Connected to server ' + url);
            self.onConnected(data);
        });

        this.connection.on('message', function (e) {
            self.onMessage(e);
            return false;
        });

        this.connection.on('disconnect', function (reason) {
            log.debug('Connection closed: ' + reason);
            if (self.disconnected_callback) {
                // FIX: onError() (below) already stashes the specific WC_ERROR
                // text on disconnectReason right before the server closes the
                // connection for a known reason (see its own FIX comment, and
                // the constructor's) -- and, unlike userclient.js's onError,
                // already appended that exact text into this same
                // jqErrorWindowDetails a moment ago. Calling _onError() again
                // here would append a second, redundant paragraph on top of
                // it (generic and less useful, or even an outright duplicate
                // of the same message), so just clear the flag and skip
                // showing anything further instead.
                if (self.disconnectReason) {
                    self.disconnectReason = null;
                    return;
                }

                // socket.io hands the 'disconnect' handler its own reason
                // string ('transport close', 'ping timeout', 'io server
                // disconnect', etc.) as the first argument -- see the
                // identical FIX comment in userclient.js's disconnect
                // handler for the full rationale. isTimeout still takes
                // priority since it reflects this client's own inactivity
                // tracking, not the transport-level reason.
                if (self.isTimeout) {
                    self._onError([lang.data['DISCONNECT_TIMEOUT']]);
                } else if (reason) {
                    self._onError([
                        lang.data['DISCONNECT_SERVER_REASON'].format([reason])
                    ]);
                } else {
                    self._onError([lang.data['DISCONNECT_LOST']]);
                }
            }
        });
    }

    // WC_ERROR's dedicated handler (see the handlers[] registration above) --
    // every WC_ERROR the gameserver currently sends is immediately followed
    // by it closing the connection (see gameserver/js/user/worldhandler.js's
    // handleLoginPlayer -- "already logged in"/"user is banned."), so this
    // stashes the message on disconnectReason (see the constructor's own FIX
    // comment) before displaying it, letting the 'disconnect' handler below
    // know this disconnect has already been explained and skip appending a
    // second, generic paragraph once the socket actually closes a moment
    // later. Kept separate from onError()/_onError() below (rather than
    // stashing there) since those are also reached from the 'disconnect'
    // handler's own fallback branches -- stashing there too would leave a
    // stale disconnectReason from one of those generic fallback messages
    // sitting around to incorrectly suppress a future, unrelated disconnect.
    onServerError(data) {
        // FIX: the gameserver now sends the shared/data/lang.json key
        // directly (e.g. 'USER_ALREADY_LOGGEDIN', 'USER_BANNED') rather than
        // a hardcoded English sentence -- resolve it here. Falls back to the
        // raw value if there's no matching lang entry (e.g. an older/
        // mismatched gameserver build still sending plain text) rather than
        // showing a blank message.
        const code = data[0];
        const message = lang.data[code] || code;

        this.disconnectReason = message;
        this.onError([message]);
    }

    onError(data) {
        const message = data[0];
        this.jqContainer.addClass('error');
        // FIX: XSS - server-supplied error message was inserted unescaped via .append(); escape before rendering
        this.jqErrorWindowDetails.append(
            '<p>' + Utils.escapeHtml(message) + '</p>'
        );
        app.loadWindow('playerwindow', 'errorwindow');
        this.jqErrorWindow.focus();
    }

    _onError(data) {
        this.onError(data);
    }

    onConnected(data) {
        // our shared data version, before the login: the game server pushes its
        // files if they're another version (clientdata.js)
        sendClientDataHello(this);
        this.sendLoginPlayer(data[0], data[1]);
        this.sendSyncTime(Date.now());
    }

    onVersion(data) {
        game.onVersionGame(data);
    }

    enable() {
        this.isListening = true;
    }

    disable() {
        this.isListening = false;
    }

    sendMessage(json) {
        let data;
        if (this.connection.connected === true) {
            // FIX: was console.warn'ing every outbound packet unconditionally, including
            // sendLoginPlayer's playername/hash - use log.debug (gated, see lib/log.js)
            if (this.useBison) {
                data = BISON.encode(json);
                // PERF: useBison is hardcoded false (see constructor), so this
                // branch never runs today, but keep a working log line for it.
                log.debug('sent=' + JSON.stringify(json));
            } else {
                data = JSON.stringify(json);
                // PERF: this used to call JSON.stringify(json) a second time
                // just to build the log message -- on every single outbound
                // packet (every move/chat/attack/etc). Reuse the string
                // already computed above instead of serializing twice.
                log.debug('sent=' + data);
            }

            try {
                this.connection.send('1' + data);
            } catch (err) {
                // FIX: was silently swallowed via console.log; surface via log.error
                log.error('Failed to send message: ' + err);
            }
        }
    }

    receiveAction(data) {
        const action = data.shift();
        if (typeof this.handlers[action] === 'function') {
            this.handlers[action].call(this, data);
        } else {
            log.error('Unknown action : ' + action);
        }
    }

    receiveActionBatch(actions) {
        actions.forEach((action) => this.receiveAction(action));
    }

    receiveSpawn(data) {
        const id = parseInt(data[0]),
            type = parseInt(data[1]),
            kind = parseInt(data[2]),
            name = data[3].length > 0 ? data[3] : null,
            mapIndex = parseInt(data[4]),
            x = parseInt(data[5]),
            y = parseInt(data[6]);

        // FIX: `currentMap.ready` is a method (registers a ready callback), not a
        // boolean, so `!game.currentMap.ready` was always false and this "don't spawn
        // before the map is ready" guard never fired; use the actual boolean flag, as
        // every other readiness check in the codebase does (see game.js/renderer.js)
        if (
            !game.currentMap.mapLoaded ||
            game.currentMap.mapIndex !== parseInt(mapIndex) ||
            id === game.player.id
        )
            return;

        // If Entity exists just re-create it.
        if (game.entityIdExists(id)) {
            const entity = game.getEntityById(id);
            game.removeEntity(entity);
        }

        if (
            type === Types.EntityTypes.ITEM ||
            type === Types.EntityTypes.ITEMLOOT
        ) {
            const item = EntityFactory.createEntity(
                type,
                kind,
                id,
                mapIndex,
                name
            );
            item.orientation = parseInt(data[7]);
            item.count = parseInt(data[8]);
            item.setPosition(x, y);
            if (this.spawn_item_callback) {
                this.spawn_item_callback(data, item); // from 8
            }
        } else {
            const level = parseInt(data[8]);
            const entity = EntityFactory.createEntity(
                type,
                kind,
                id,
                mapIndex,
                name,
                level
            );
            entity.setPosition(x, y);
            if (this.spawn_character_callback) {
                this.spawn_character_callback(data, entity); // from 6
            }
        }
    }

    onSyncTime(data) {
        Utils.setWorldTime(parseInt(data[0]), parseInt(data[1]));
    }
}

installGameClientCallbacks(GameClient.prototype);
installGameClientSend(GameClient.prototype);
