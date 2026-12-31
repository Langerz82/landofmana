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

// The messages the server sends, in full (shared/js/packets.js): what is on the
// wire, which clients already out there read, and what a client reads from it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import Types from '../../shared/js/gametypes.js';
import Messages from '../../js/net/message.js';
import ItemRoom from '../../js/items/itemroom.js';
import { AuctionRecord } from '../../js/world/auction.js';
import { PACKETS, pack, unpack } from '../../shared/js/packets.js';
import { makeWorld } from '../helpers/gameworld.js';

const E = Types.EntityTypes;
const BOB = 50000, ANN = 50001, NOW = 1e12;

// What each of build()'s messages is on the wire, after its type.
const WIRE = {
    'WC_SPAWN player': [BOB, 1, 1, 'Bob', 0, 168, 168, 2, 1, 90, 100, 0, 77, 0],
    'WC_SPAWN mob': [1, 2, 1, '', 0, 200, 200, 1, 7, 40, 50, 1, 'bigrat'],
    'WC_SPAWN item': [2, 3, 20, '', 0, 200, 216, 1, 3],
    'WC_SPAWN npc': [3, 5, 3, 'Eldius', 0, 200, 200, 2, 3],
    'WC_SPAWN moving npc': [4, 6, 1, 'Belara', 0, 200, 200, 2, 4, 'npc9'],
    'WC_SPAWN block': [5, 8, 1, 'block-idle', 0, 200, 200, 2],
    'WC_SPAWN node': [6, 10, 1, 'tree', 0, 200, 200, 2, 3, 'axe'],
    WC_DESPAWN: [BOB, 0, 168, 168],
    WC_TELEPORT_MAP: [3, 1, 168, 200, -1],
    WC_MOVE: [NOW, 0, BOB, 3, 1, 500, 0, 170],
    WC_MOVEPATH: [NOW, 0, BOB, 2, 0, 500, [168, 168], [168, 200]],
    WC_CHANGEPOINTS: [BOB, 90, 100, -5],
    WC_DAMAGE: [BOB, 1, 2, -10, 40, 50, 1, 1],
    'WC_DAMAGE with effects': [1, BOB, 1, -3, 90, 100, 0, 0, 8, 9],
    WC_ERROR: ['banned'],
    WC_NOTIFY: ['CHAT', 'NO_PLAYER_EXIST', 'Zed', 4],
    'WC_NOTIFY alone': ['CHAT', 'CHATFLOOD'],
    WC_SPEECH: [1, ['QUESTS', '12', 0], ['north']],
    'WC_SPEECH slow': [1, ['QUESTS_REWARD'], [], 12345],
    WC_CHAT: [BOB, 'world', 'hi', 'Bob'],
    WC_SKILLLOAD: [2, 300],
    WC_SKILL_XP: [2, 2, 300, 3, 400],
    WC_SKILLEFFECTS: [BOB, 3, 4000, 5, 700],
    WC_SKILL_CAST: [BOB, 3, 1, ANN],
    WC_STATINFO: [1, 2, 3, 4, 6, 90, 100],
    WC_STAT: ['exp.base', 500, 20],
    WC_LEVELUP: ['sword', 6, 700],
    WC_ITEMLEVELUP: [4, 5, 77],
    WC_PLAYERINFO: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    WC_APPEARANCE: ['BQ', 0, 100, 200],
    WC_ITEMSLOT: [0, 3, 0, 20, 3, 0, 0, 0, 1, -1, 4, 2, 5, 800, 900, 77],
    WC_GOLD: [11, 12, 13],
    WC_HARVEST: [BOB, 1, 5, 6, 3000],
    'WC_HARVEST ends': [BOB, 2, 5, 6],
    WC_SET_SPRITE: [BOB, 77, 5],
    WC_BLOCK_MODIFY: [BOB, 1, 1],
    WC_DAILY_TASKS: [60, [['kill', 5, 1, 20, 30]]],
    WC_LEADERBOARD: [[['xp', [['Bob', 5]], 1, 5]]],
    WC_STORY: [1, 0, 1, 10, 'missing', 1, 17, 71, '100:71', 'Halius', 5, [[16, 32]], 1],
    'WC_STORY all done': [1, 3, 10, 10, 'end', 0, 0, 0, '', '', 0, [], 0],
    'WC_STORY chapter': [2, 1, 'missing', 500],
    WC_AUCTIONOPEN: [2, 1, 6, 'Ann', 999, 4, 2, 5, 800, 900, 77],
    WC_PARTY: [1, 'Bob', 'Ann'],
    'WC_PARTY nobody': [1],
    'WC_PARTY invite': [2, ANN, 'Ann'],
    WC_GUILD: [1, 3, 'Owls', 'Bob', 1, 'Zed', 0],
    'WC_GUILD none': [1, 0, ''],
    'WC_GUILD invite': [2, 3, 'Owls', 'Ann'],
    'WC_GUILD chat': [3, 'Ann', 'hoot']
};

// The messages, about Bob and what stands around.
function build({ world, map, join }) {
    world.mobCallback = world.npcMoveCallback = { setCallbacks() {} };
    const bob = join('Bob');
    const ann = join('Ann');
    const { entities } = map;
    Object.assign(bob.stats, { hp: 90, hpMax: 100, ep: 5, epMax: 10, attack: 1, defense: 2, health: 3, luck: 4, free: 6 });
    const exps = { base: 1, attack: 2, defense: 3, sword: 4, bow: 5, hammer: 6, axe: 7, logging: 8, mining: 9 };
    Object.assign(bob.stats.exp, exps);
    bob.orientation = 2;
    bob.items.gold = [11, 12];
    bob.user.gems = 13;
    bob.activeEffects = [{ skillId: 3, duration: 5000, startedAt: NOW - 1000 }, { skillId: 4, duration: 0 }, { skillId: 5, duration: 700 }];
    const place = (type, more) => entities.createEntity({ type, x: 200, y: 200, ...more });
    const mob = place(E.MOB, { kind: 1, spriteName: 'bigrat' });
    Object.assign(mob, { level: 7, isAggressive: true, orientation: 1 });
    Object.assign(mob.stats, { hp: 40, hpMax: 50 });
    const potion = new ItemRoom([20, 3, 0, 0, 0]);
    const sword = new ItemRoom([2, 5, 800, 900, 77]);
    Object.assign(potion, { slot: 0 });
    Object.assign(sword, { slot: 4 });
    const item = entities.createItem(new ItemRoom([20, 3, null, null, 0]), 200, 216);
    item.orientation = 1;

    return {
        'WC_SPAWN player': new Messages.Spawn(bob),
        'WC_SPAWN mob': new Messages.Spawn(mob),
        'WC_SPAWN item': new Messages.Spawn(item),
        'WC_SPAWN npc': new Messages.Spawn(place(E.NPCSTATIC, { kind: 3, name: 'Eldius' })),
        'WC_SPAWN moving npc': new Messages.Spawn(place(E.NPCMOVE, { kind: 1, name: 'Belara', spriteName: 'npc9' })),
        'WC_SPAWN block': new Messages.Spawn(place(E.BLOCK, { kind: 1, name: 'block-idle' })),
        'WC_SPAWN node': new Messages.Spawn(place(E.NODE, { kind: 1, level: 3, weaponType: 'axe', name: 'tree' })),
        WC_DESPAWN: new Messages.Despawn(bob),
        WC_TELEPORT_MAP: new Messages.TeleportMap(3, 1, 168, 200, -1),
        WC_MOVE: new Messages.Move(bob, 3, 1, 0, 170),
        WC_MOVEPATH: new Messages.MovePath(bob, [[168, 168], [168, 200]]),
        WC_CHANGEPOINTS: new Messages.ChangePoints(bob, { hp: -5 }),
        WC_DAMAGE: new Messages.Damage([bob, mob, -10, 1, 0, true]),
        'WC_DAMAGE with effects': new Messages.Damage([mob, bob, -3, 0, [8, 9], false]),
        WC_ERROR: new Messages.Error('banned'),
        WC_NOTIFY: new Messages.Notify('CHAT', 'NO_PLAYER_EXIST', ['Zed', 4]),
        'WC_NOTIFY alone': new Messages.Notify('CHAT', 'CHATFLOOD'),
        WC_SPEECH: new Messages.Speech(mob, ['QUESTS', '12', 0], ['north']),
        'WC_SPEECH slow': new Messages.Speech(mob, 'QUESTS_REWARD', null, 12345),
        WC_CHAT: new Messages.Chat(bob, 'world', 'hi'),
        WC_SKILLLOAD: new Messages.SkillLoad(2, 300),
        WC_SKILL_XP: new Messages.SkillXP([2, 300, 3, 400]),
        WC_SKILLEFFECTS: new Messages.SkillEffects(bob),
        WC_SKILL_CAST: new Messages.SkillCast(bob, 3, [mob, null, ann]),
        WC_STATINFO: new Messages.StatInfo(bob),
        WC_STAT: new Messages.Stat('exp.base', 500, 20),
        WC_LEVELUP: new Messages.LevelUp('sword', 6, 700),
        WC_ITEMLEVELUP: new Messages.ItemLevelUp(4, sword),
        WC_PLAYERINFO: new Messages.PlayerInfo(bob),
        WC_APPEARANCE: new Messages.AppearanceList({ looks: [1, 0, 1] }, { prices: [0, 100, 200] }),
        WC_ITEMSLOT: new Messages.ItemSlot(0, [potion, { slot: 1, itemKind: -1 }, sword]),
        WC_GOLD: new Messages.Gold(bob),
        WC_HARVEST: new Messages.Harvest(bob, 1, 5, 6, 3000),
        'WC_HARVEST ends': new Messages.Harvest(bob, 2, 5, 6),
        WC_SET_SPRITE: new Messages.setSprite(bob, 77, 5),
        WC_BLOCK_MODIFY: new Messages.BlockModify(mob, bob.id, 1),
        WC_DAILY_TASKS: new Messages.DailyTasks(60, [{ kind: 'kill', target: 5, progress: 1, xp: 20, gold: 30 }]),
        WC_LEADERBOARD: new Messages.Leaderboard([['xp', [['Bob', 5]], 1, 5]]),
        WC_STORY: new Messages.Story({
            mode: 0, chapter: 1, chapters: 10, chapterId: 'missing', done: 1, total: 17, npcQuestId: 71,
            npcKey: '100:71', npcName: 'Halius', level: 5, exits: [[16, 32]], town: true
        }),
        'WC_STORY all done': new Messages.Story({ mode: 3, chapter: 10, chapters: 10, chapterId: 'end' }),
        'WC_STORY chapter': new Messages.StoryChapter({ index: 0, id: 'missing', gold: 500 }),
        WC_AUCTIONOPEN: new Messages.AuctionOpen(2, [[6, new AuctionRecord('Ann', 999, sword)]]),
        WC_PARTY: new Messages.Party(['Bob', 'Ann']),
        'WC_PARTY nobody': new Messages.Party([]),
        'WC_PARTY invite': new Messages.PartyInvite(ann),
        WC_GUILD: new Messages.Guild(3, 'Owls', ['Bob', 1, 'Zed', 0]),
        'WC_GUILD none': new Messages.Guild(0, '', []),
        'WC_GUILD invite': new Messages.GuildInvite(3, 'Owls', 'Ann'),
        'WC_GUILD chat': new Messages.GuildChat('Ann', 'hoot')
    };
}

test('what is on the wire', (t) => {
    const scene = makeWorld(t);
    t.mock.method(Date, 'now', () => NOW);
    console.error.mock.resetCalls();
    const messages = build(scene);
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(WIRE).sort());
    for (const [name, message] of Object.entries(messages))
        assert.deepEqual(pack(message.serialize()), [Types.Messages[name.split(' ')[0]], ...WIRE[name]], name);
    // (pack() reports a field left out)
    assert.deepEqual(console.error.mock.calls.map((c) => c.arguments), []);
});

test('every message in the list is one the server makes', () => {
    const made = new Set(Object.keys(WIRE).map((name) => name.split(' ')[0]));
    const listed = new Set(Object.keys(PACKETS).map((name) => name.split(':')[0]));
    assert.deepEqual([...listed].filter((name) => !made.has(name)), []);
    for (const name of listed) assert.ok(Types.Messages[name], name);
});

test('what was packed can be read by field', () => {
    const { WC_SPAWN, WC_PARTY, WC_QUEST } = Types.Messages;
    const back = ([type, ...data]) => unpack(type, data);
    const mob = {
        id: 1, type: E.MOB, kind: 2, name: '', map: 0, x: 8, y: 24, orientation: 1, level: 7, hp: 40, hpMax: 50, aggressive: 1
    };
    const packet = pack([WC_SPAWN, mob]);
    assert.deepEqual(packet, [WC_SPAWN, 1, E.MOB, 2, '', 0, 8, 24, 1, 7, 40, 50, 1]);
    assert.deepEqual(back(packet), { ...mob, sprite: null });
    assert.deepEqual(back(pack([WC_PARTY, { kind: 1, members: ['Bob'] }])), { kind: 1, members: ['Bob'] });
    assert.deepEqual(back([WC_PARTY, 7, 'from a newer server']), { kind: 7 });
    assert.deepEqual(back(pack([WC_QUEST, [1, 2]])), [1, 2], 'not in the list');
});

test('a field the server left out is reported once, and the rest stay in their places', (t) => {
    t.mock.method(console, 'error', () => {});
    const packet = () => pack([Types.Messages.WC_GOLD, { gold: 1, gems: 3 }]);
    assert.deepEqual(packet(), [Types.Messages.WC_GOLD, 1, null, 3]);
    packet();
    assert.deepEqual(console.error.mock.calls.map((c) => c.arguments), [['packets.js: WC_GOLD without bankGold']]);
});
