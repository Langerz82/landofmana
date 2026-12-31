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

// Connection for an inbound socket.io Socket
// (https://github.com/socketio/socket.io).

import { Connection } from './wsbase.js';

export default class SocketioConnection extends Connection {
    constructor(id, connection, server) {
        super(id, connection, server);

        // (id and ack: from a gameserver, see WebsocketServer.confirm())
        this._connection.on('message', (msg, id, ack) => {
            if (this._server.confirm(id, ack)) this._decodeAndDispatch(msg);
        });

        this._connection.on('disconnect', (reason) => {
            // For work still in progress for this connection (a password
            // check, a queued packet): there is nobody left to do it for.
            this.isClosed = true;
            this.closeReason = reason;
            console.info(
                'Client closed socket ' + this._connection.conn.remoteAddress
            );
            if (this.closeCallback) this.closeCallback(this._connection);
            if (this._server.disconnectionCallback)
                this._server.disconnectionCallback(this);
            this._server.removeConnection(this.id);
        });
    }

    sendUTF8(data) {
        this._connection.send(data);
    }

    // After any queued sends (see _afterSends() in wsbase.js).
    disconnect() {
        this._afterSends(() => this._connection.disconnect());
    }
}
