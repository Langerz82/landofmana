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

// The userserver refuses a save that doesn't fit the shared protocol, and the
// player then keeps what they had at login -- so nothing a player can do may
// make their save fail (protocol.repairPlayerSave).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import protocol from '../../js/net/protocol.js';
import { check as formatCheck } from '../../js/net/format.js';
import { Types } from '../../js/core/common.js';

const item = (slot) => ({ slot, kind: 50, count: 1, durability: 900, durabilityMax: 900, experience: 0 });
const quest = (id, count) => ({ id, type: 1, npcQuestId: 1, count, status: 1, data1: 0, data2: 0 });
const names = ['base', 'attack', 'defense', 'move', 'sword', 'bow', 'hammer', 'axe', 'logging', 'mining'];
const save = (info = {}, quests = []) => [
    Types.UserMessages.WU_SAVE_PLAYER_DATA,
    'Hero',
    [
        ['alice', null, 100, '', 0],
        {
            name: 'Hero',
            map: { mapIndex: 0, x: 0, y: 0, orientation: 0 },
            stats: { attack: 2, defense: 2, health: 2, energy: 2, luck: 2, free: 0 },
            exps: Object.fromEntries(names.map((n) => [n, 0])),
            gold: 5, skills: [0], pStats: { pvpKills: 0, pvpDeaths: 0 },
            sprites: { armor: 77, weapon: 0, archerArmor: 151, archerWeapon: 50 },
            colors: [0, 0], shortcuts: {}, completeQuests: {},
            ...info
        },
        quests, [], [item(0)], [], []
    ],
    0
];

test('completing hundreds of quests can still be saved', () => {
    const completeQuests = {};
    for (let i = 1; i <= 5000; i++) completeQuests[i] = { npcid: 1, reward: 1 };
    assert.equal(protocol.check(save({ completeQuests })).reason, '');
});

test('any shortcut the game accepts can be saved', () => {
    const max = protocol.LIMITS.itemKindMax;
    assert.ok(formatCheck([Types.Messages.CW_SHORTCUT, 0, 1, max]));
    assert.equal(protocol.check(save({ shortcuts: { 0: [0, 1, max] } })).reason, '');
});

test('holding more than 99 quest items, and many open quests, can be saved', () => {
    const quests = Array.from({ length: 200 }, (_, i) => quest(i + 1, 150));
    assert.equal(protocol.check(save({}, quests)).reason, '');
});

test('a save with bad fields is put right and keeps everything else', (t) => {
    t.mock.method(console, 'error', () => {});
    const message = save(
        { gold: 1e12, shortcuts: { 0: [0, 1, 99999], 1: ['x', 1, 5], 2: [2, 1, 34] }, daily: { day: 5 }, tutorialTips: [5] },
        [quest(1, 1e9), { nonsense: true }]
    );
    message[2][4].push({ ...item(1), kind: null });
    assert.equal(protocol.check(message).ok, false);
    protocol.repairPlayerSave(message[2]);
    assert.equal(protocol.check(message).reason, '');
    const [, info, quests, , inventory] = message[2];
    assert.equal(info.gold, protocol.LIMITS.playerGoldMax);
    assert.deepEqual(info.shortcuts, { 0: [0, 1, 2000], 2: [2, 1, 34] });
    assert.equal(info.daily, undefined);
    assert.equal(info.tutorialTips, undefined);
    assert.equal(quests.length, 1);
    assert.deepEqual(inventory, [item(0)]);
});
