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
import { once } from 'node:events';
import WS from '../../js/ws/ws.js';

test('GET /status gives the status, if the server has one', async (t) => {
    for (const method of ['info', 'log']) t.mock.method(console, method, () => {});
    const server = new WS.WebsocketServer({ port: 0, ip: '127.0.0.1' });
    t.after(() => server._ioServer.close());
    const http = server._protoServer;
    if (!http.listening) await once(http, 'listening');
    const get = (path, options) => fetch('http://127.0.0.1:' + http.address().port + path, options);

    assert.equal((await get('/status')).status, 404);
    server.onRequestStatus(() => JSON.stringify([3]));
    const answer = await get('/status?x=1');
    assert.equal(answer.status, 200);
    assert.match(answer.headers.get('content-type'), /json/);
    assert.deepEqual(await answer.json(), [3]);
    assert.equal((await get('/status', { method: 'POST' })).status, 404);
    assert.equal((await get('/statuses')).status, 404);
});
