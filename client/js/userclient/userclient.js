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
// NOTE: lib/pako.js is imported for its side effect (it sets `window.pako`), same as in
// gameclient.js. `BISON` isn't loaded: it's only used if useBison is turned on.
import GameClient from '../gameclient/gameclient.js';
import SkillHandler from '../skillhandler.js';
import Quest from '../quest.js';
import Achievement from '../achievement.js';
import '../lib/pako.js';
// FIX (maintainability): UserClient's own behavior is split across these mixin modules for
// readability, same pattern used for gameclient/gameclient.js. Each install* call below merges
// plain-function methods onto UserClient.prototype; they're not subclasses/separate instances,
// just UserClient's own methods living in separate files.
import { installUserClientCallbacks } from './userclientcallbacks.js';
import { installUserClientSend } from './userclientsend.js';

/* global Types, Utils, log, lang, pako, BISON */
// FIX: 'log' was used throughout this file (log.info/log.error/log.debug) but missing from
// this eslint no-undef hint; added for consistency with gameclient.js's equivalent comment

export default class UserClient {
    constructor(config, useServer) {
        this.connection = null;
        this.config = config;

        // NOTE: cached here (rather than lazily in userclient/userclientcallbacks.js,
        // where jqContainer is also used) since that file's proto.onVersion etc. are
        // mixed onto UserClient.prototype and run with `this` bound to this instance -
        // see installUserClientCallbacks(UserClient.prototype) below.
        this.jqContainer = $('#container');
        this.jqErrorWindowDetails = $('#errorwindow .errordetails');
        this.jqErrorWindow = $('#errorwindow');
        this.jqPlayerSelect = $('#player_select');
        this.jqPlayerServer = $('#player_server');
        this.jqPlayerCreateForm = $('#player_create_form');

        this.handlers = {};
        this.handlers[Types.UserMessages.UC_WORLD_READY] = this.onWorldReady;

        this.handlers[Types.Messages.BI_SYNCTIME] = this.onSyncTime;
        this.handlers[Types.UserMessages.UC_ERROR] = this.onError;
        this.handlers[Types.UserMessages.UC_VERSION] = this.onVersion;

        this.handlers[Types.UserMessages.UC_PLAYER_SUM] = this.onPlayerSummary;
        this.handlers[Types.UserMessages.UC_WORLDS] = this.onWorlds;
        this.handlers[Types.UserMessages.UC_USER_INFO] = this.onUserInfo;
        this.handlers[Types.UserMessages.UC_NOTICE] = this.onNotice;

        this.useBison = false;
        this.versionChecked = false;

        // Set by app.js's info_callback right before the server is known to
        // close this connection for a specific reason (ban, no gameserver
        // online, already logged in, etc.) -- see the 'disconnect' handler
        // below for how it's consumed.
        this.disconnectReason = null;

        this.useServer = useServer;
        this.enable();

        this.connect();
    }

    enable() {
        this.isListening = true;
    }

    disable() {
        this.isListening = false;
    }

    connect() {
        // FIX (hygiene): removed the duplicate `var self = this;` (was declared twice)
        const self = this;
        // NOTE: whether this connects over ws vs wss depends entirely on
        // this.config.protocol, sourced from config/config_build.json at runtime;
        // that build config lives outside this client/js tree and isn't visible here,
        // so it should be confirmed separately that production builds set protocol to
        // a secure scheme (wss).
        const url =
            this.config.protocol +
            '://' +
            this.config.host +
            ':' +
            this.config.port +
            '/';

        log.info('Trying to connect to server : ' + url);
        app.jqLoginInfo.text('Connecting to RRO2 server...');

        self.connection = io(url, {
            forceNew: true,
            reconnection: false,
            timeout: 10000,
            // FIX (dead code): removed stale commented-out secure/transports/rejectUnauthorized/ca
            // options - rejectUnauthorized was already commented out (i.e. cert validation was
            // NOT being disabled, which is the safe state) and `ca: data` referenced an undefined
            // `data` variable; neither was doing anything
            transports: ['websocket']
        });

        self.connection.on('connect', function () {
            log.info(
                'Connected to server ' +
                    self.config.host +
                    ':' +
                    self.config.port
            );
            self.onConnected();
        });

        self.connection.on('connect_error', function (e) {
            const reason = lang.data['CONNECT_ERROR'];
            self._onError([reason]);
            // FIX: fail_callback is set by app.js's userClient() right after
            // constructing this UserClient, but nothing here ever called it -
            // the login form had no way to learn a connection attempt had
            // failed (only the separate #errorwindow shown by _onError above
            // reflected it). Wire it up so both fire together.
            if (self.fail_callback) self.fail_callback(reason);
            log.error(e, true);
        });

        self.onMessage = function (data) {
            // FIX: was console.warn'ing every inbound packet unconditionally, including
            // login/session data - use log.debug, which is already gated behind the log
            // level (see lib/log.js) so this is silent outside debug builds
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
                // NOTE: substr(1) strips only the single '2' method marker set above via data[0];
                // this matches gameclient.js's identical compressed-message handling, so it is
                // consistent with the app-level protocol (a single leading marker char), not a bug.
                const buffer = Utils._base64ToArrayBuffer(data.substr(1));
                try {
                    const message = pako.inflate(buffer, {
                        gzip: true,
                        to: 'string'
                    });
                    fnProcessMessage(message);
                } catch (err) {
                    // FIX: was silently swallowed via console.log; surface via log.error so decode
                    // failures are visible/gated the same way as other errors in this file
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

        self.connection.on('message', this.onMessage);

        self.connection.on('error', function (e) {
            const reason = lang.data['CONNECT_ERROR'];
            self._onError([reason]);
            // FIX: same fail_callback wiring as connect_error above.
            if (self.fail_callback) self.fail_callback(reason);
            log.error(e, true);
        });

        self.connection.on('disconnect', function (reason) {
            log.debug('Connection closed: ' + reason);
            // FIX: this whole block used to be gated behind
            // `if (self.disconnected_callback)`, but nothing anywhere ever set
            // that property - UserClient has no onDisconnected-style setter
            // (unlike GameClient; compare gameclientcallbacks.js's
            // onDisconnected(), which clientcallbacks.js actually calls). So
            // this condition was always false and a lost connection to the
            // login/lobby server failed completely silently: no error window,
            // no login-form message, nothing. Removed the dead guard so the
            // error is actually shown, and also invoke fail_callback (see
            // connect_error above) so the login form reflects it too.
            //
            // NOTE: onWorldReady() (userclientcallbacks.js) deliberately calls
            // connection.disconnect() as the normal handoff from the
            // userserver to the gameserver once login is complete - that's
            // expected behavior, not a lost/failed connection, so it sets
            // self.intentionalDisconnect first and this handler must skip
            // showing an error for it.
            if (self.intentionalDisconnect) return;

            // socket.io hands the 'disconnect' handler its own reason string
            // ('transport close', 'ping timeout', 'io server disconnect',
            // etc.) as the first argument -- previously ignored, so the
            // player only ever saw the generic isTimeout-vs-not message
            // below with no indication of what actually happened. When
            // socket.io does supply one, show it alongside a message that
            // the server has disconnected instead of the generic fallback;
            // isTimeout still takes priority since it reflects this client's
            // own inactivity tracking, not the transport-level reason.
            let message;
            if (self.disconnectReason) {
                // FIX: app.js's info_callback stashes the actual, specific
                // reason here (e.g. "You have been banned.") whenever the
                // server sends a UC_ERROR it's known to close the connection
                // right after (see the FIX comments at each
                // `self.userclient.disconnectReason = ...` call site there).
                // That real reason is far more useful than anything derived
                // below from socket.io's own transport-level reason string,
                // so prefer it when present. Cleared immediately after use so
                // a stale reason from an earlier, unrelated error can never
                // leak into a later disconnect.
                message = self.disconnectReason;
                self.disconnectReason = null;
            } else if (self.isTimeout) {
                message = lang.data['DISCONNECT_TIMEOUT'];
            } else if (reason) {
                message = lang.data['DISCONNECT_SERVER_REASON'].format([
                    reason
                ]);
            } else {
                message = lang.data['DISCONNECT_LOST'];
            }
            self._onError([message]);
            if (self.fail_callback) self.fail_callback(message);
        });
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

    sendMessage(json) {
        let data;
        if (this.connection.connected === true) {
            // FIX: was console.warn'ing every outbound packet unconditionally, including
            // sendLoginUser's username/hash - use log.debug (gated, see lib/log.js)
            if (this.useBison) {
                data = BISON.encode(json);
                // PERF: useBison is hardcoded false (see constructor), so this
                // branch never runs today, but keep a working log line for it.
                log.debug('sent=' + JSON.stringify(json));
            } else {
                data = JSON.stringify(json);
                // PERF: this used to call JSON.stringify(json) a second time
                // just to build the log message -- on every single outbound
                // packet. Reuse the string already computed above instead of
                // serializing twice.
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

    onConnected() {
        log.info('Starting client/server handshake');

        this.sendUserConnected();
    }

    _onError(data) {
        const message = data[0];
        this.jqContainer.addClass('error');
        // FIX: XSS - server-supplied error message was inserted unescaped via .html(); escape before rendering
        this.jqErrorWindowDetails.html(
            '<p>' + Utils.escapeHtml(message) + '</p>'
        );
        app.loadWindow('loginwindow', 'errorwindow');
        this.jqErrorWindow.focus();
    }
}

installUserClientCallbacks(UserClient.prototype);
installUserClientSend(UserClient.prototype);
