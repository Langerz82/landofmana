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

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { readSharedFiles, sharedHash } from '../../js/lib/shareddata.js';

function sharedDir(t, eol) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shared-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.mkdirSync(path.join(dir, 'data'));
    fs.mkdirSync(path.join(dir, 'maps/map0'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'data/lang.json'), ['{', '"A": "é — ü\\n"', '}', ''].join(eol));
    fs.writeFileSync(path.join(dir, 'maps/map0/map0.json'), '[1,2]');
    return dir;
}

test('the shared files are the same with Windows and with Linux line endings', (t) => {
    const windows = readSharedFiles(sharedDir(t, '\r\n'));
    const linux = readSharedFiles(sharedDir(t, '\n'));
    assert.deepEqual(windows.map((f) => f.path), ['data/lang.json', 'maps/map0/map0.json']);
    assert.equal(sharedHash(windows), sharedHash(linux));
    for (let i = 0; i < linux.length; i++) assert.deepEqual(windows[i].data, linux[i].data);
    assert.equal(linux[0].data.toString('utf8'), '{\n"A": "é — ü\\n"\n}\n');
});
