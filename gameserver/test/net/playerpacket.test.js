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

// The WC_PLAYER login packet (net/playerpacket.js). The clients read it by
// position, so the layout is checked field by field.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlayerPacket } from '../../js/net/playerpacket.js';
import { Types } from '../../js/core/common.js';

const item = (kind) => ({ toArray: () => [kind, 1, 100, 100, 0] });

function makePlayer() {
    const stats = { hp: 50, ep: 40, attack: 1, defense: 2, health: 3, energy: 4, luck: 5, free: 6, exp: {} };
    for (const k of ['base', 'attack', 'defense', 'move', 'sword', 'bow', 'hammer', 'axe', 'logging', 'mining'])
        stats.exp[k] = k.length;
    return {
        id: 7,
        name: 'Bob',
        mapIndex: 103,
        x: 16,
        y: 32,
        stats,
        colors: ['c0', 'c1'],
        user: { gems: 9 },
        items: {
            gold: [100, 200],
            equipment: { rooms: [item(1), null, item(2)] },
            inventory: { _occupiedCount: 1, rooms: [null, item(3)] },
            bank: { _occupiedCount: 0, rooms: [null] }
        },
        getSprite: (type) => 'sprite' + type,
        quests: { quests: [] },
        achievements: [{ toClient: () => ['a1', 'a2'] }],
        skills: [{ skillXP: '12' }, { skillXP: 34 }],
        shortcuts: { 0: [1, 2, 3], 1: null, 2: ['4', '5', '6'] }
    };
}

test('WC_PLAYER sections, in wire order', () => {
    const packet = buildPlayerPacket(makePlayer());
    const header = packet.slice(0, 31);
    assert.equal(header[0], Types.Messages.WC_PLAYER);
    assert.deepEqual(header.slice(3, 8), [7, 'Bob', 103, 16, 32]);
    assert.deepEqual(header.slice(8, 10), [50, 40]);
    assert.deepEqual(header.slice(20, 25), ['c0', 'c1', 100, 200, 9]);
    assert.deepEqual(header.slice(25), [1, 2, 3, 4, 5, 6]);

    const rest = packet.slice(31);
    assert.deepEqual(rest, [
        2, 1, 1, 100, 100, 0, 2, 1, 100, 100, 0, // equipment: 2 items
        'sprite0', 'sprite1',
        1, 3, 1, 100, 100, 0, // inventory: 1 item
        0, // bank: empty
        0, // no unfinished quests
        1, 'a1', 'a2', // achievements
        2, 12, 34, // skill XP
        3, 1, 2, 3, 4, 5, 6 // shortcut slots counted (3), set ones sent (2)
    ]);
});

test('completed quests are left out; unfinished ones carry their text references', () => {
    const p = makePlayer();
    p.quests.quests = [
        { status: Types.QuestStatus.COMPLETE, toClient: () => ['done'] },
        { status: 0, toClient: () => ['open', 1], id: 1, type: 0, object: {} }
    ];
    const packet = buildPlayerPacket(p);
    const at = packet.indexOf('open');
    assert.equal(packet[at - 1], 1, 'one quest');
    assert.equal(typeof packet[at + 2], 'string', 'URI-encoded text references');
    assert.ok(!packet.includes('done'));
});
