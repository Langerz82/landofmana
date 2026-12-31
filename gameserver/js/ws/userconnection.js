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
import { randomUUID } from 'node:crypto';
import io_client from 'socket.io-client';
import { Types } from '../core/common.js';
import { Connection } from '../../shared/server/ws/index.js';
import Utils from '../../shared/server/serverutils.js';
import protocol from '../net/protocol.js';

// The messages that open a link are for that one only. (As send() encodes them: they
// are too short to be compressed.)
const { WU_CONNECT_WORLD, WU_GAMESERVER_INFO } = Types.UserMessages;
const OPENING_RE = new RegExp('^1\\[(' + WU_CONNECT_WORLD + '|' + WU_GAMESERVER_INFO + ')[,\\]]');

// How many messages are kept for a userserver that has confirmed none so far.
const UNCONFIRMED_MAX = 1000;

// Every other message is confirmed by the userserver
// (shared/server/ws/websocketserver.js confirm()). When the link drops, those that
// weren't are sent again on the next one: a sale's gold or a player's last save may
// have been lost with it. Each keeps its id, so the userserver ignores one that did
// arrive.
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
        // Encoded messages waiting for the next link, in order: { id, data }.
        this._unsent = [];
        // Those sent on this one, until they are confirmed: id -> data.
        this._unconfirmed = new Map();
        this._confirms = false; // the userserver has confirmed one, so it does
        this._idPrefix = randomUUID() + ':';
        this._idCount = 0;
        this._open = false; // logged in on this link: sendUnsent()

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
            self._open = false;
            // socket.io sends what it still holds before it reports the new
            // connection, so ahead of WU_CONNECT_WORLD, and the userserver
            // would drop those messages (a player's last save, say) and close
            // the link again. They are among the unconfirmed ones, for sendUnsent().
            const held = new Set(self._connection.sendBuffer.map((packet) => packet.data[2]));
            self._connection.sendBuffer = [];
            // (an older userserver never confirms: only what surely wasn't sent)
            const lost = [...self._unconfirmed]
                .filter(([id]) => self._confirms || held.has(id))
                .map(([id, data]) => ({ id, data }));
            self._unconfirmed.clear();
            self._unsent = lost.concat(self._unsent);
            // The reason tells app/bootstrap.js whether this was our own disconnect()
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
            if (!this._connection.connected) return; // (dropped again: the next one)
            this._open = true;
            const unsent = this._unsent;
            this._unsent = [];
            for (const packet of unsent) this._emit(packet);
        });
    }

    _emit({ id, data }) {
        this._unconfirmed.set(id, data);
        if (!this._confirms && this._unconfirmed.size > UNCONFIRMED_MAX)
            this._unconfirmed.delete(this._unconfirmed.keys().next().value);
        this._connection.emit('message', data, id, () => {
            this._confirms = true;
            this._unconfirmed.delete(id);
        });
    }

    disconnect() {
        console.info('USER CONNECTION - DISCONNECT.');
        this._connection.disconnect();
    }

    sendUTF8(data) {
        if (this._connection) {
            if (OPENING_RE.test(data)) {
                if (this._connection.connected) this._connection.emit('message', data);
                return;
            }
            const packet = { id: this._idPrefix + ++this._idCount, data };
            if (this._open) this._emit(packet);
            else this._unsent.push(packet);
        } else {
            console.error('this connection not set.');
            console.warn(Utils.captureStack());
        }
    }
}
