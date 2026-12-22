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

// WS.userConnection: the gameserver side of the gameserver<->userserver
// link, built on socket.io-client and the shared Connection base class.
import io_client from 'socket.io-client';
import { Connection } from '../../shared/server/ws/index.js';
import Utils from '../core/utils.js';
import protocol from '../net/protocol.js';

export default class UserConnection extends Connection {
    constructor(id, connection, server) {
        super(id, connection, server);
        const self = this;
        // The userserver link carries bulk data (full player saves, the whole
        // auction list), so it gets a much larger decompression cap than a
        // game client connection (see Connection's constructor in wsbase.js).
        this.maxInflateBytes = 64 * 1024 * 1024;

        // Listeners for onConnectUser() / onClose().
        this._connectListeners = [];
        this._closeListeners = [];
        // Encoded messages that were on their way out when the link dropped.
        this._unsent = [];

        // NOTE: the userserver's socketioConnection.send() (userserver/js/ws.js)
        // used to prefix large/compressed messages with 'z|'; it now always
        // uses the same '2' prefix this class's own send() (shared
        // Connection.send()) uses, so both ends of this link agree on one
        // format. The shared decoder (wsbase.js's _decodeAndDispatch) no
        // longer accepts a 'z|' variant at all.
        this.fnOnMessage = function (msg) {
            self._decodeAndDispatch(msg);
        };
    }

    connect(connectString, tlsOptions) {
        const self = this;
        const tls = tlsOptions || {};

        this._connection = io_client.connect(connectString, {
            reconnect: true,
            rejectUnauthorized: tls.rejectUnauthorized !== false,
            ...(tls.ca ? { ca: tls.ca } : {})
        });

        this._connection.on('connect_error', function (err) {
            const ctx = err && err.context;
            let detail = '';
            if (ctx && ctx.status) {
                detail = 'HTTP ' + ctx.status +
                    (ctx.status === 403 ? ' -- refused by the userserver (check world_allowed_ips)' : '');
            } else if (ctx && ctx.statusText) {
                const e = ctx.statusText;
                detail = (e && (e.code || e.message)) || String(e);
                if (e && e.code && e.message && !String(e.message).includes(e.code))
                    detail = e.code + ': ' + e.message;
            } else if (err && err.description && typeof err.description === 'object') {
                const d = err.description;
                detail = d.code || d.message || String(d);
            }
            console.warn(
                'Failed to connect to the userserver at ' + connectString + ': ' +
                    ((err && err.message) || err) +
                    (detail ? ' (' + detail + ')' : '')
            );
        });

        this._connection.on('error', function (err) {
            console.error('userserver connection error: ' + ((err && err.message) || err));
        });

        this._connection.on('message', this.fnOnMessage);

        this._connection.on('connect', function (socket) {
            console.info('CONNECTED! YAYYYY');

            self._connection.off('message').on('message', self.fnOnMessage);
            for (const fn of self._connectListeners) fn.call(self, self);
        });

        const fnDisconnect = function (reason) {
            console.info('USER CONNECTION CLOSED. reason=' + reason);
            // FIX: socket.io sends what it still holds before it reports the
            // new connection, so ahead of WU_CONNECT_WORLD: the userserver
            // dropped those messages (a player's last save, say) and closed
            // the link again. Keep them for sendUnsent().
            for (const packet of self._connection.sendBuffer) self._unsent.push(packet.data[1]);
            self._connection.sendBuffer = [];
            // The reason tells main.js whether this was our own disconnect()
            // ("io client disconnect") or the userserver going away.
            for (const fn of self._closeListeners) fn.call(self, reason);
            // After a dropped link socket.io keeps trying to reconnect by itself
            // (app/bootstrap.js gives up after a while). It doesn't when either
            // side disconnected on purpose.
            if (reason === 'io client disconnect' || reason === 'io server disconnect')
                self.disconnect();
        };
        this._connection.on('disconnect', fnDisconnect);
    }

    // callback(connection) runs, with `this` the connection, each time the
    // link to the userserver is (re)established. Any number of listeners.
    onConnectUser(callback) {
        this._connectListeners.push(callback);
    }

    // callback(reason) runs when the link to the userserver closes. Any
    // number of listeners.
    onClose(callback) {
        this._closeListeners.push(callback);
    }

    // Every message to the userserver is checked against the shared
    // protocol first (shared/server/protocol/worlduser.js): a mismatch is
    // logged here, naming the field, and the message is still sent (the
    // userserver rejects it too). Encoding and sending is the shared
    // Connection.send().
    send(message) {
        protocol.checkOutgoing(message, 'UserConnection');
        super.send(message);
    }

    // After the login on a new link: what the last one didn't get to send.
    sendUnsent() {
        this._afterSends(() => {
            const unsent = this._unsent;
            this._unsent = [];
            for (const data of unsent) this.sendUTF8(data);
        });
    }

    disconnect() {
        console.info('USER CONNECTION - DISCONNECT.');
        this._connection.disconnect();
    }

    sendUTF8(data) {
        if (this._connection) {
            if (this._connection.connected) this._connection.emit('message', data);
            else this._unsent.push(data);
        } else {
            console.error('this connection not set.');
            console.warn(Utils.captureStack());
        }
    }
}
