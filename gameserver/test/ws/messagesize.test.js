// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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
// How long a message from a player's client may be (shared/server/ws/websocketserver.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { io } from 'socket.io-client';
import WS from '../../js/ws/ws.js';
import { Types } from '../../js/core/common.js';
import { ENTITY_ID_MAX } from '../../shared/server/ids.js';

test('the longest message a client has arrives, and a far longer one disconnects it', { timeout: 5000 }, async (t) => {
    for (const method of ['info', 'log']) t.mock.method(console, method, () => {});
    const server = new WS.WebsocketServer({ port: 0, ip: '127.0.0.1' });
    const http = server._protoServer;
    if (!http.listening) await once(http, 'listening');
    const received = [];
    server.onConnect((conn) => conn.listen((message) => received.push(message)));
    const client = io('http://127.0.0.1:' + http.address().port, { transports: ['websocket'], reconnection: false });
    t.after(() => {
        client.close();
        server._ioServer.close();
    });
    await once(client, 'connect');

    const longest = [Types.Messages.CW_WHO, Array(999).fill(ENTITY_ID_MAX)];
    client.send('1' + JSON.stringify(longest));
    for (let i = 0; i < 100 && received.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(received, [longest]);

    const gone = once(client, 'disconnect');
    client.send('1' + JSON.stringify([Types.Messages.CW_CHAT, 'x'.repeat(40000)]));
    await gone;
    assert.equal(received.length, 1);
});
