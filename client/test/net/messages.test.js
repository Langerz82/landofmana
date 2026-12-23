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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { anything, loggedErrors, sockets } from '../helpers/browser.js';

await import('../../js/home.js');
const { setApp } = await import('../../js/context.js');
const { default: Types } = await import('../../shared/js/gametypes.js');
const { default: GameClient } = await import('../../js/gameclient/gameclient.js');
const { default: UserClient } = await import('../../js/userclient/userclient.js');
const { default: ClientCallbacks } = await import('../../js/clientcallback/clientcallbacks.js');

setApp(anything());

// The ways the servers send a message (shared/server/ws/wsbase.js send(), and
// sendUTF8() for a plain comma-separated one).
const plain = (message) => '1' + JSON.stringify(message);
const gzipped = (message) => '2' + gzipSync(JSON.stringify(message), { level: 1 }).toString('base64');

const TYPE = 9001; // not a real message type

function connect(kind) {
    let client;
    if (kind === 'game') {
        client = new GameClient();
        client.connect('http://localhost/', ['Name', 'hash']);
    } else {
        client = new UserClient({ protocol: 'http', host: 'localhost', port: 1 }, 'world');
    }
    const received = [];
    client.handlers[TYPE] = (data) => received.push(data);
    return { client, received, socket: sockets.at(-1) };
}

for (const kind of ['game', 'user']) {
    test(kind + ' client: reads plain, batched and comma-separated messages', () => {
        const { received, socket } = connect(kind);
        socket.receive('message', plain([TYPE, 1, 'one']));
        socket.receive('message', plain([[TYPE, 2], [TYPE, 3]]));
        socket.receive('message', TYPE + ',4,four');
        assert.deepEqual(received, [[1, 'one'], [2], [3], ['4', 'four']]);
    });

    test(kind + ' client: reads a big gzipped message', () => {
        const { received, socket } = connect(kind);
        const batch = Array.from({ length: 300 }, (_, i) => [TYPE, i, 'Snake \u00e9 ' + i]);
        assert.ok(JSON.stringify(batch).length >= 2048, 'big enough for the server to gzip it');
        loggedErrors.length = 0;
        socket.receive('message', gzipped(batch));
        assert.deepEqual(loggedErrors, []);
        assert.equal(received.length, 300);
        assert.deepEqual(received[299], [299, 'Snake \u00e9 299']);
    });

    test(kind + ' client: a damaged or unknown message is logged, not thrown', () => {
        const { received, socket } = connect(kind);
        loggedErrors.length = 0;
        socket.receive('message', '2' + Buffer.from('not gzip').toString('base64'));
        socket.receive('message', plain([TYPE + 1, 1]));
        assert.equal(loggedErrors.length, 2);
        socket.receive('message', plain([TYPE, 'still works']));
        assert.deepEqual(received, [['still works']]);
    });

    test(kind + ' client: sends messages the servers can read', () => {
        const { client, socket } = connect(kind);
        client.sendMessage([TYPE, 'hi']);
        assert.equal(socket.sent.at(-1), plain([TYPE, 'hi']));
    });
}

test('every game server message has a real type and a handler', () => {
    const client = new GameClient();
    client.callbacks = new ClientCallbacks(client);
    client.setHandlers();
    const types = new Set(Object.values(Types.Messages).map(String));
    for (const [type, handler] of Object.entries(client.handlers)) {
        assert.ok(types.has(type), 'a handler is registered for message type ' + type);
        assert.equal(typeof handler, 'function', 'handler for message type ' + type);
    }
});
