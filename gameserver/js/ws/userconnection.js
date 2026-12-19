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
import Utils from '../utils.js';
import protocol from '../protocol.js';

export default class UserConnection extends Connection {
    constructor(id, connection, server) {
        super(id, connection, server);
        const self = this;
        // The userserver link carries bulk data (full player saves, the whole
        // auction list), so it gets a much larger decompression cap than a
        // game client connection (see Connection's constructor in wsbase.js).
        this.maxInflateBytes = 64 * 1024 * 1024;

        // NOTE: the userserver's socketioConnection.send() (userserver/js/ws.js)
        // used to prefix large/compressed messages with 'z|'; it now always
        // uses the same '2' prefix this class's own send() (shared
        // Connection.send()) uses, so both ends of this link agree on one
        // format. The shared decoder (wsbase.js's _decodeAndDispatch) no
        // longer accepts a 'z|' variant at all -- see its FIX comment.
        this.fnOnMessage = function (msg) {
            self._decodeAndDispatch(msg);
        };
    }

    connect(connectString, tlsOptions) {
        const self = this;
        const tls = tlsOptions || {};

        this._connection = io_client.connect(connectString, {
            reconnect: true,
            // FIX: was hard-coded `false` -- over https the gameserver
            // accepted ANY certificate, so anyone able to intercept the link
            // could impersonate the userserver. Verified by default now; see
            // main.js for the user_tls_ca / user_tls_insecure config keys.
            rejectUnauthorized: tls.rejectUnauthorized !== false,
            ...(tls.ca ? { ca: tls.ca } : {})
        });

        this._connection.on('connect_error', function (err) {
            // FIX: was `console.info(String((err && err.message) || err))`, which prints `{}`
            // for an Error (its fields aren't enumerable), hiding the reason.
            // socket.io-client puts the transport's own error (e.g.
            // ECONNREFUSED, a TLS certificate error, or the HTTP status when
            // the userserver refuses the handshake) in err.description.
            // With the default polling transport, err.context is the
            // request: status 0 means no HTTP response at all (port closed,
            // host unreachable, firewall, TLS failure), and the socket-level
            // error is in context.statusText. A non-zero status is the HTTP
            // status the userserver answered with (403 = refused by
            // world_allowed_ips).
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
            if (self.connectionUserCallback) self.connectionUserCallback(self);
        });

        const fnDisconnect = function (reason) {
            //try { throw new Error(); } catch (e) { console.error(e.stack); }
            console.info('USER CONNECTION CLOSED. reason=' + reason);
            // The reason tells main.js whether this was our own disconnect()
            // ("io client disconnect") or the userserver going away.
            if (self.closeCallback) {
                self.closeCallback(reason);
            }
            self.disconnect();
            //self._connection.disconnect();
            //self._connection.offAny();
            //delete self._connection;
        };
        this._connection.on('disconnect', fnDisconnect);
    }

    onConnectUser(callback) {
        this.connectionUserCallback = callback;
    }

    // callback(reason) runs when the link to the userserver closes.
    onClose(callback) {
        this.closeCallback = callback;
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

    disconnect() {
        console.info('USER CONNECTION - DISCONNECT.');
        //this._connection.removeAllListeners(['message']);
        this._connection.disconnect();
        //this._connection.off();
    }

    sendUTF8(data) {
        //console.info("sendUTF8 - "+data);
        if (this._connection) {
            this._connection.emit('message', data);
        } else {
            console.error('this connection not set.');
            // PERF/FIX: consolidated into Utils.captureStack() (utils.js) --
            // the throw/catch was unnecessary; `new Error().stack` alone
            // gives the same trace.
            console.warn(Utils.captureStack());
        }
    }
}
