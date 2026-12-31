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

// The shared files a client may ask for (net/clientdata.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initClientData, handleClientDataPacket } from '../../js/net/clientdata.js';

test('single files are limited per address, not only per connection', (t) => {
    for (const method of ['info', 'warn', 'error']) t.mock.method(console, method, () => {});
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clientdata-'));
    t.after(() => fs.rmSync(dir, { recursive: true }));
    fs.mkdirSync(path.join(dir, 'data'));
    fs.mkdirSync(path.join(dir, 'maps'));
    fs.writeFileSync(path.join(dir, 'data/lang.json'), '{"a":1}');
    initClientData({ client_data: { shared_dir: dir } });

    // How many of `connections` new connections get the whole set.
    const served = (ip, connections) => {
        let count = 0;
        for (let i = 0; i < connections; i++) {
            const conn = { id: i, _connection: { remoteAddress: ip }, send: (m) => (count += m[1] === 1 ? 1 : 0) };
            handleClientDataPacket(conn, [1, 'data/lang.json']);
            handleClientDataPacket(conn, [1, 'data/lang.json']); // more than the set
        }
        return count;
    };
    assert.equal(served('8.8.8.8', 30), 10);
    assert.equal(served('8.8.4.4', 3), 3);
});
