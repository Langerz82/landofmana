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

// Every text the server names (Messages.Notify) is one the clients have: one
// they don't have is shown to the player as its bare name, e.g. "CHATFLOOD".

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Lang from '../../shared/data/lang.json' with { type: 'json' };

const JS = path.resolve(import.meta.dirname, '../../js');

test('every text that the server sends is in lang.json', () => {
    const unknown = [];
    let found = 0;
    for (const file of fs.readdirSync(JS, { recursive: true })) {
        if (!file.endsWith('.js')) continue;
        const source = fs.readFileSync(path.join(JS, file), 'utf8');
        // (not one that is only the start of a name: 'DAILY_TASK_DONE_' + ...)
        for (const [, key] of source.matchAll(/\bNotify\(\s*'\w+',\s*'([A-Z][A-Z0-9_]+)'\s*[,)]/g)) {
            found++;
            if (!Object.hasOwn(Lang.EN, key)) unknown.push(file + ': ' + key);
        }
    }
    assert.ok(found > 30, 'found only ' + found);
    assert.deepEqual(unknown, []);
});
