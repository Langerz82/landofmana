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
import { Connection } from '../../shared/server/ws/wsbase.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('the last message goes out well before the socket closes, and nothing more is read', async () => {
    const events = [];
    const received = [];
    const conn = { remoteAddress: 'test', close: () => void events.push(['close', Date.now()]) };
    const c = new Connection(1, { conn, remoteAddress: 'test' }, null);
    c.sendUTF8 = (data) => void events.push([data, Date.now()]);
    c.listen((message) => void received.push(message));

    c._decodeAndDispatch('1[1]');
    await wait(5);
    c._decodeAndDispatch('1[2]'); // still queued when close() is called
    c.send([105, 'full']);
    c.close('test');
    c.close('test');
    c._decodeAndDispatch('1[3]');
    await wait(400);

    assert.deepEqual(events.map(([what]) => what), ['1[105,"full"]', 'close']);
    assert.ok(events[1][1] - events[0][1] >= 200);
    assert.deepEqual(received, [[1]]);
});
