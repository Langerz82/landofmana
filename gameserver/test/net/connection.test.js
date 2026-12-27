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

// The shared transport (shared/server/ws/).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { Connection, WebsocketServer } from '../../shared/server/ws/index.js';
import { CONNECTION_ID_MIN, ENTITY_ID_MAX } from '../../shared/server/ids.js';

test('connection ids stay in range and skip those in use', () => {
    const server = { _connections: { [CONNECTION_ID_MIN]: {} }, _counter: ENTITY_ID_MAX - CONNECTION_ID_MIN };
    const next = () => WebsocketServer.prototype._createId.call(server);
    assert.deepEqual([next(), next()], [ENTITY_ID_MAX, CONNECTION_ID_MIN + 1]);
});

const settle = () => new Promise((r) => setTimeout(r, 50));
function connection(t) {
    for (const level of ['log', 'info', 'warn', 'error']) t.mock.method(console, level, () => {});
    let closed = 0;
    const got = [];
    const conn = new Connection(1, { conn: { close: () => closed++ } });
    conn.listen((m) => got.push(m));
    return { conn, got, closed: () => closed };
}

test('a connection that keeps sending bad compressed packets is closed', async (t) => {
    const { conn, got, closed } = connection(t);
    for (let i = 0; i < 5; i++) conn._decodeAndDispatch('2bm90Z3ppcA==');
    await settle();
    // close() waits a moment (wsbase.js CLOSE_DELAY_MS)
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(closed(), 1);
    assert.deepEqual(got, []);
});

test('only arrays reach the listener', async (t) => {
    const { conn, got } = connection(t);
    for (const m of ['1null', '15', '1"x"', '1[7]']) conn._decodeAndDispatch(m);
    conn._decodeAndDispatch('2' + zlib.gzipSync('[8]').toString('base64'));
    await settle();
    assert.deepEqual(got, [[7], [8]]);
});
