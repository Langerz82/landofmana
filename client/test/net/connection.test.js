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
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { anything, loggedErrors, sockets } from '../helpers/browser.js';

await import('../../js/home.js');
const { setApp } = await import('../../js/context.js');
const { default: lang } = await import('../../js/data/langdata.js');
const { default: Connection } = await import('../../js/net/connection.js');

setApp(anything());

// The ways the servers send a message (shared/server/ws/wsbase.js send(), and
// sendUTF8() for a plain comma-separated one).
const plain = (message) => '1' + JSON.stringify(message);
const gzipped = (message) => '2' + gzipSync(JSON.stringify(message), { level: 1 }).toString('base64');

// A connection that keeps what it receives, and what it shows the player.
function connect() {
    const received = [];
    const shown = [];
    const failed = [];
    class TestClient extends Connection {
        constructor() {
            super(new Map([[1, (client, data) => received.push(data)]]));
        }
        onConnected() {
            this.sendMessage(['hello']);
        }
        onFailed(message) {
            failed.push(message);
        }
        showError(message) {
            shown.push(message);
        }
    }
    const client = new TestClient();
    client.open('http://localhost/');
    loggedErrors.length = 0;
    return { client, received, shown, failed, socket: sockets.at(-1) };
}

test('reads plain, batched and comma-separated messages', () => {
    const { received, socket } = connect();
    socket.receive('message', plain([1, 1, 'one']));
    socket.receive('message', plain([[1, 2], [1, 3]]));
    socket.receive('message', '01,4,four');
    assert.deepEqual(received, [[1, 'one'], [2], [3], ['4', 'four']]);
});

test('reads a big gzipped message', () => {
    const { received, socket } = connect();
    const batch = Array.from({ length: 300 }, (_, i) => [1, i, 'Snake \u00e9 ' + i]);
    assert.ok(JSON.stringify(batch).length >= 2048, 'big enough for the server to gzip it');
    socket.receive('message', gzipped(batch));
    assert.deepEqual(loggedErrors, []);
    assert.equal(received.length, 300);
    assert.deepEqual(received[299], [299, 'Snake \u00e9 299']);
});

test('a damaged or unknown message is logged, not thrown', () => {
    const { received, socket } = connect();
    socket.receive('message', '2' + Buffer.from('not gzip').toString('base64'));
    socket.receive('message', '1[not json');
    socket.receive('message', plain([2, 1]));
    assert.equal(loggedErrors.length, 3);
    socket.receive('message', plain([1, 'still works']));
    assert.deepEqual(received, [['still works']]);
});

test('an error in a handler is not mistaken for a damaged message', () => {
    const { client, socket } = connect();
    client.handlers.set(1, () => {
        throw new TypeError('bug in the handler');
    });
    assert.throws(() => socket.receive('message', gzipped([1])), /bug in the handler/);
});

test('an error in one message of a batch does not lose the others', () => {
    const { client, received, socket } = connect();
    client.handlers.set(2, () => {
        throw new TypeError('bug in the handler');
    });
    assert.throws(() => socket.receive('message', plain([[1, 1], [2], [1, 2], [2], [1, 3]])), /bug in the handler/);
    assert.deepEqual(received, [[1], [2], [3]]);
    assert.equal(loggedErrors.length, 1, 'the second error, as only one can be thrown');
});

test('sends messages the servers can read, only while connected', () => {
    const { client, socket } = connect();
    socket.receive('connect');
    client.sendMessage([1, 'hi']);
    socket.connected = false;
    client.sendMessage([1, 'too late']);
    assert.deepEqual(socket.sent, [plain(['hello']), plain([1, 'hi'])]);
});

test('a lost connection shows the best reason known', () => {
    const lose = (prepare, reason) => {
        const c = connect();
        prepare(c.client);
        c.socket.receive('disconnect', reason);
        assert.deepEqual(c.failed, c.shown);
        return c.shown;
    };
    const nothing = () => {};
    assert.deepEqual(lose((c) => (c.disconnectReason = 'Banned'), 'transport close'), ['Banned']);
    assert.deepEqual(lose((c) => (c.isTimeout = true), 'transport close'), [lang.data['DISCONNECT_TIMEOUT']]);
    assert.match(lose(nothing, 'ping timeout')[0], /ping timeout/);
    assert.deepEqual(lose(nothing), [lang.data['DISCONNECT_LOST']]);
    assert.deepEqual(lose((c) => c.close(), 'io client disconnect'), [], 'left on purpose');
});

test('a connection that cannot be made is reported', () => {
    const { shown, failed, socket } = connect();
    socket.receive('connect_error', new Error('refused'));
    assert.deepEqual(shown, [lang.data['CONNECT_ERROR']]);
    assert.deepEqual(failed, shown);
});

test('the error window is outside the login screens, which are hidden in the game', () => {
    const html = readFileSync(new URL('../../debug.html', import.meta.url), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    let depth = 0;
    let inIntro = false;
    for (const [tag, id] of [...html.slice(html.indexOf('<div id="intro">')).matchAll(/<(?:div\b(?:[^>]*?\bid="([^"]*)")?[^>]*|\/div)>/g)].map((m) => [m[0], m[1]])) {
        depth += tag === '</div>' ? -1 : 1;
        if (id === 'errorwindow') inIntro = true;
        if (depth === 0) break;
    }
    assert.equal(inIntro, false);
    assert.ok(html.includes('id="errorwindow"'));
});
