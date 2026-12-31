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

// Small bugs found by reading the code: what each looked like is in the tests' names.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import { Types } from '../../js/core/common.js';
import Messages from '../../js/net/message.js';
import Area from '../../js/area/area.js';
import EntityArea from '../../js/area/entityarea.js';
import MobData, { getByLevelRange } from '../../js/data/mobdata.js';
import EntityQuests from '../../js/quests/entityquests.js';
import AppearanceData from '../../js/data/appearancedata.js';
import protocol from '../../js/net/protocol.js';
import { pack } from '../../shared/js/packets.js';

const M = Types.Messages;
const queued = (p, type) => p.map.entities.broadcaster.packets.get(p.id).filter((m) => m[0] === type);

test('a character being loaded is no news to the players around', (t) => {
    const { map, join, load } = makeWorld(t);
    const p = join('Hero');
    p.map.entities.broadcaster.packets.get(p.id).length = 0;
    load('Other');
    assert.deepEqual(queued(p, M.WC_CHANGEPOINTS), []);
    // ... unlike one who is there
    const other = join('Third');
    other.modHp(-5);
    assert.equal(queued(p, M.WC_CHANGEPOINTS).at(-1)[1], other.id);
    assert.equal(map.entities.players.size, 2);
});

test('who enters the world is announced to the others, not to themselves', (t) => {
    const { join } = makeWorld(t);
    const entered = (p, name) => queued(p, M.WC_NOTIFY).filter((m) => m.includes('MAP_ENTERED') && m.includes(name)).length;
    const [a, b] = [join('Aa'), join('Bb')];
    assert.deepEqual([entered(a, 'Bb'), entered(b, 'Bb'), entered(a, 'Aa')], [1, 0, 0]);
});

test('0 is a position like any other', () => {
    const entity = { id: 5, x: 300, y: 400, moveSpeed: 500, map: { index: 0 } };
    assert.deepEqual(pack(new Messages.Move(entity, 1, 0, 0, 0).serialize()).slice(-2), [0, 0]);
    assert.deepEqual(pack(new Messages.Move(entity, 1, 0).serialize()).slice(-2), [300, 400]);
});

test('a rectangle finds its spots at the first try, all over itself', () => {
    let tries = 0;
    const map = { isColliding: () => (tries++, false) };
    const area = new Area(map, 1, 160, 320, 64, 48);
    const contains = area.contains;
    let looked = 0;
    area.contains = function (...args) {
        looked++;
        return contains.apply(this, args);
    };
    const seen = new Set();
    for (let i = 0; i < 2000; i++) {
        const { x, y } = area._getRandomPositionInsideArea(1);
        seen.add(x + ',' + y);
    }
    assert.deepEqual([looked, tries], [2000, 2000]);
    assert.equal(seen.size, 4 * 3); // every tile
});

test('an area of items makes that many items, not stacks of that many', (t) => {
    const { map } = makeWorld(t);
    const area = new EntityArea(map, 1, 160, 160, 160, 160);
    const data = { type: Types.EntityTypes.ITEM, kind: 34, count: 5 };
    area.addEntities(data, 0);
    assert.deepEqual([...map.entities.items.values()].map((i) => i.room.itemNumber), [1, 1, 1, 1, 1]);
    assert.equal(area.entities.length, 5);
    assert.deepEqual(data, { type: Types.EntityTypes.ITEM, kind: 34, count: 5 });
    // a type that can't be made leaves the area empty
    const empty = new EntityArea(map, 2, 160, 160, 160, 160);
    empty.addEntities({ type: 99, kind: 1, count: 3 }, 0);
    assert.equal(empty.entities.length, 0);
});

test('monsters whose levels lie inside those of the area are found for it', (t) => {
    const kind = Object.values(MobData.Kinds).find((k) => k && k.minLevel > 0);
    const { minLevel, maxLevel, level } = kind;
    t.after(() => Object.assign(kind, { minLevel, maxLevel, level }));
    Object.assign(kind, { level: 0, minLevel: 12, maxLevel: 14 });
    const found = (min, max) => getByLevelRange(min, max).includes(kind);
    assert.deepEqual([found(10, 20), found(13, 13), found(14, 30), found(1, 12)], [true, true, true, true]);
    assert.deepEqual([found(1, 11), found(15, 20)], [false, false]);
});

test('a repeatable quest with nothing to hand over is offered again', (t) => {
    const { map, join } = makeWorld(t);
    const p = join('Hero');
    p.quests.claimChapters = p.quests.sendNpcQuestState = () => {};
    const npc = new EntityQuests({ id: 1, name: 'Npc', npcQuestId: 1, map });
    for (const [id, repeatable] of [[1, true], [2, false]]) {
        const quest = { id, repeatable, reward: [], gold: 0 };
        npc.quests[id] = quest;
        p.quests.completeQuests[id] = { npcid: 1 };
        assert.equal(npc.giveReward(p, quest), false);
    }
    assert.deepEqual(Object.keys(p.quests.completeQuests), ['2']);
});

test('there is room for every look there is', () => {
    assert.equal(protocol.LIMITS.playerLooksTotal, AppearanceData.Data.length);
    const prices = AppearanceData.Data.map(() => 500);
    assert.equal(protocol.check([Types.UserMessages.WU_SAVE_PLAYER_LOOKS, prices]).reason, '');
});
