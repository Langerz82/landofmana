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

// What the server writes down of what players say.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import { Types } from '../../js/core/common.js';

test('a whisper is not written to the console, world chat is', (t) => {
    const { map, join } = makeWorld(t);
    const [alice, bob] = [join('Alice'), join('Bob')];
    alice.chatCooldown = { tryUse: () => true };
    const say = (text) => alice.connection.receive([Types.Messages.CW_CHAT, text]);
    say('/w Bob meet me at the well');
    say('/s Alice: Bob meet me at the well');
    say('/wBob meet me at the well'); // (mistyped)
    say('hello everyone');
    const heard = JSON.stringify(map.entities.broadcaster.packets.get(bob.id));
    assert.equal(heard.split('(whisper) meet me at the well').length - 1, 2);
    const logged = ['log', 'info', 'warn', 'error', 'debug']
        .flatMap((level) => console[level].mock.calls.map((c) => c.arguments.join(' '))).join('\n');
    assert.doesNotMatch(logged, /at the well/);
    assert.match(logged, /Chat: Alice: hello everyone/);
});
