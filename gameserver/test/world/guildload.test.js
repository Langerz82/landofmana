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

// The saved guild list, loaded back: a guild left out would be gone with the next save.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import GuildManager, { cleanGuildName } from '../../js/world/guildmanager.js';

test('a guild whose name is no longer allowed is kept', (t) => {
    const { world } = makeWorld(t);
    const rows = [
        [1, 'Knights', 'Ann', ['Ann', 'Bob']],
        [2, 'Dumbass Club', 'Cat', ['Cat']],
        [5, 'No-Longer Valid', 'Dan', ['Dan']]
    ];
    assert.equal(cleanGuildName(rows[1][1]), null);
    const guilds = new GuildManager(world);
    guilds.load(JSON.stringify(rows));
    assert.deepEqual(JSON.parse(guilds.serialize()), rows);
    assert.equal(guilds.getGuildOf('cat').id, 2);
    assert.equal(guilds.nextId, 6);
});

test('an unusable guild is left out, and said so', (t) => {
    const { world } = makeWorld(t);
    const guilds = new GuildManager(world);
    guilds.load(JSON.stringify([[1, '', 'Ann', ['Ann']], [2, 'x'.repeat(33), 'Bob', ['Bob']], [3, 'Good', 'Cat', ['Cat']]]));
    assert.deepEqual([...guilds.guilds.keys()], [3]);
    assert.equal(console.error.mock.callCount(), 2);
});
