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

// One connection to a server: opening it, reading and sending messages,
// handing each one to its handler, and telling the player when it goes wrong.
// UserClient (login, characters) and GameClient (the world) extend it. The
// other end is shared/server/ws/wsbase.js.
//
// A subclass passes its message table to super(): a Map from a message's type
// to (client, data) => ..., where data is the message without its type, as
// read() returns it. It also has onConnected(), and can override read() and
// onFailed().
import { app } from '../context.js';
import Utils from '../utils.js';
import lang from '../data/langdata.js';
import log from '../log.js';
// Sets the global `pako`, like lib/localforage.js in app.js.
import '../lib/pako.js';

/* global io, pako */

export default class Connection {
    constructor(handlers) {
        this.handlers = handlers;
        this.socket = null;

        // Why the server is about to close this connection, when it said so
        // (GameClient's onServerError(), app/answers.js): shown
        // instead of the vaguer reason the socket gives.
        this.disconnectReason = null;
        // Set when the server says the player was inactive for too long.
        this.isTimeout = false;
        // Set by close(): losing the connection is then no error.
        this.closing = false;

        this.jqContainer = $('#container');
        this.jqErrorWindow = $('#errorwindow');
        this.jqErrorWindowDetails = $('#errorwindow .errordetails');
    }

    open(url) {
        log.info('Connecting to ' + url);
        this.socket = io(url, {
            forceNew: true,
            reconnection: false,
            timeout: 10000,
            transports: ['websocket']
        });

        this.socket.on('connect', () => {
            log.info('Connected to ' + url);
            this.onConnected();
        });
        this.socket.on('message', (text) => this.receive(text));
        this.socket.on('connect_error', (err) => this.onConnectError(err));
        this.socket.on('error', (err) => this.onConnectError(err));
        this.socket.on('disconnect', (reason) => this.onDisconnect(reason));
    }

    // Leaves on purpose, so no error is shown.
    close() {
        this.closing = true;
        if (this.socket) this.socket.disconnect();
    }

    // ---- Receiving

    // A message is '1' + JSON, '2' + base64 of gzipped JSON (big ones), or
    // plain comma-separated values (only WC_ types, which start with a 3).
    receive(text) {
        log.debug('recv: ' + text);
        let message;
        try {
            if (text[0] === '2') {
                const json = pako.inflate(Utils._base64ToArrayBuffer(text.slice(1)), { to: 'string' });
                log.debug('message: ' + json);
                message = JSON.parse(json);
            } else if (text[0] === '1') {
                message = JSON.parse(text.slice(1));
            } else {
                message = text.split(',');
            }
        } catch (err) {
            log.error('Failed to read server message: ' + err);
            return;
        }
        if (!Array.isArray(message)) return;
        // Several messages can come as one: [[type, ...], [type, ...], ...]
        this.dispatchAll(Array.isArray(message[0]) ? message : [message]);
    }

    // An error in one message's handler doesn't stop the messages after it. It's
    // thrown once they are done, so that it still shows up as the bug it is.
    dispatchAll(messages) {
        const errors = [];
        for (const message of messages) {
            try {
                this.dispatch(message);
            } catch (err) {
                errors.push(err);
            }
        }
        for (const err of errors.slice(1)) log.error('Failed to handle a server message: ' + ((err && err.stack) || err));
        if (errors.length > 0) throw errors[0];
    }

    dispatch(message) {
        const type = Number(message.shift());
        const handler = this.handlers.get(type);
        if (handler) handler(this, this.read(type, message));
        else log.error('Unknown message type: ' + type);
    }

    // What a handler gets of a message, from what came after its type.
    read(type, data) {
        return data;
    }

    // BI_SYNCTIME, from either server.
    onSyncTime(data) {
        Utils.setWorldTime(Number(data[0]), Number(data[1]));
    }

    // ---- Sending

    sendMessage(message) {
        if (!this.socket.connected) return;
        const json = JSON.stringify(message);
        log.debug('sent: ' + json);
        try {
            this.socket.send('1' + json);
        } catch (err) {
            log.error('Failed to send message: ' + err);
        }
    }

    // ---- When it goes wrong

    onConnectError(err) {
        const message = this.connectErrorText();
        this.showError(message);
        this.onFailed(message);
        log.error(err, true);
    }

    onDisconnect(reason) {
        log.debug('Connection closed: ' + reason);
        if (this.closing) return;

        // socket.io's own reason ('transport close', 'ping timeout', ...) is
        // only shown when nothing better is known.
        let message;
        if (this.disconnectReason) message = this.disconnectReason;
        else if (this.isTimeout) message = lang.data['DISCONNECT_TIMEOUT'];
        else if (reason) message = lang.data['DISCONNECT_SERVER_REASON'].format([reason]);
        else message = lang.data['DISCONNECT_LOST'];
        this.disconnectReason = null;

        this.showError(message);
        this.onFailed(message);
    }

    connectErrorText() {
        return lang.data['CONNECT_ERROR'];
    }

    // The connection couldn't be made or was lost; the error window is already up.
    onFailed(message) {}

    showError(message) {
        this.jqContainer.addClass('error');
        this.jqErrorWindowDetails.html('<p>' + Utils.escapeHtml(message) + '</p>');
        app.showErrorWindow();
        this.jqErrorWindow.focus();
    }
}
