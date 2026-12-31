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

// How many connections one address may have (shared/server/ws/connectionlimit.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { io } from 'socket.io-client';
import ConnectionLimit from '../../shared/server/ws/connectionlimit.js';
import WS from '../../js/ws/ws.js';

test('an address gets max connections, and room again as they close', () => {
    const limit = new ConnectionLimit(2);
    const first = limit.enter('8.8.8.8');
    assert.ok(first && limit.enter('::ffff:8.8.8.8'));
    assert.equal(limit.enter('8.8.8.8'), null);
    assert.ok(limit.enter('8.8.4.4'));
    first();
    first(); // counts once
    assert.ok(limit.enter('8.8.8.8'));
    assert.equal(limit.enter('8.8.8.8'), null);
});

test('nothing is kept for an address that has gone', () => {
    const limit = new ConnectionLimit(2);
    for (const leave of [limit.enter('8.8.8.8'), limit.enter('8.8.8.8')]) leave();
    assert.equal(limit.open.size, 0);
});

test('one IPv6 network counts as one address', () => {
    const limit = new ConnectionLimit(2);
    assert.ok(limit.enter('2001:db8::1') && limit.enter('2001:db8:0:0:5:6:7:8'));
    assert.equal(limit.enter('2001:db8::2'), null);
    assert.ok(limit.enter('2001:db8:0:1::1'));
});

test('the own network, and a limit of 0, are not limited', () => {
    const limit = new ConnectionLimit(1);
    for (const ip of ['127.0.0.1', '::1', '::ffff:10.0.0.3', '192.168.1.2', '172.16.0.1', 'fd00::1'])
        assert.ok(limit.enter(ip) && limit.enter(ip), ip);
    assert.ok(limit.enter('172.32.0.1'));
    assert.equal(limit.enter('172.32.0.1'), null);
    for (const none of [new ConnectionLimit(0), new ConnectionLimit(undefined)])
        assert.ok(none.enter('8.8.8.8') && none.enter('8.8.8.8'));
});

test('a server closes the connection of an address with too many', async (t) => {
    for (const method of ['info', 'log', 'warn']) t.mock.method(console, method, () => {});
    // (this machine isn't limited: make it look like another)
    const enter = ConnectionLimit.prototype.enter;
    t.mock.method(ConnectionLimit.prototype, 'enter', function () {
        return enter.call(this, '8.8.8.8');
    });
    const server = new WS.WebsocketServer({ port: 0, ip: '127.0.0.1', max_connections_per_ip: 1 });
    const http = server._protoServer;
    if (!http.listening) await once(http, 'listening');
    const sockets = [];
    t.after(() => {
        for (const s of sockets) s.disconnect();
        server._ioServer.close();
    });
    const open = () => {
        const s = io('http://127.0.0.1:' + http.address().port, {
            transports: ['websocket'], reconnection: false, forceNew: true
        });
        sockets.push(s);
        return new Promise((resolve) => {
            s.on('connect', () => resolve([s, true]));
            s.on('connect_error', () => resolve([s, false]));
            s.on('disconnect', () => resolve([s, false]));
        });
    };
    const [first, ok] = await open();
    assert.equal(ok, true);
    assert.equal((await open())[1], false);
    assert.equal(Object.keys(server._connections).length, 1);
    first.disconnect();
    for (let i = 0; i < 100 && Object.keys(server._connections).length > 0; i++)
        await new Promise((r) => setTimeout(r, 10));
    assert.equal((await open())[1], true);
});
