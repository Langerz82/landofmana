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

// Quests that parties share, NPCs without quests, and leaving and kicking.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import { Types } from '../../js/core/common.js';
import NpcData from '../../js/data/npcdata.js';
import QuestData from '../../js/data/questdata.js';
import MobCallback from '../../js/callbacks/mobcallback.js';
import Quest, { getQuestObject } from '../../js/quests/quest.js';

const M = Types.Messages;
const KILL = Types.QuestType.KILLMOBKIND;

const told = (p) =>
    p.map.entities.broadcaster.packets.get(p.id).filter((m) => m[0] === M.WC_NOTIFY).map((m) => m[2]);
const says = (p) =>
    p.map.entities.broadcaster.packets.get(p.id).filter((m) => m[0] === M.WC_SPEECH).map((m) => m[2]);

function killQuest(player, kind, count = 3) {
    const quest = new Quest([777, KILL, 1, 0, 1, 0, 0, getQuestObject([Types.EntityTypes.MOB, kind, count, 0, 0, 99])]);
    player.quests.quests.push(quest);
    return quest;
}

test('a kill counts for the quests of the party members around', (t) => {
    const { world, map, join } = makeWorld(t);
    world.mobCallback = new MobCallback();
    map.entities.mobAI = { mobsToRespawn: [] };
    const [killer, near, far, dead, stranger] = ['Killer', 'Near', 'Far', 'Dead', 'Stranger'].map((n) => join(n));
    const party = world.party.addParty(killer, near);
    party.addName(far.name);
    party.addName(dead.name);
    far.setPosition(168 + 16 * 200, 168);
    dead.isDead = true;
    const mob = map.entities.addMob(1, 168, 184, null);
    mob.stats.hpMax = mob.stats.hp = 10;
    const quests = [killer, near, far, dead, stranger].map((p) => killQuest(p, 1));
    const other = killQuest(near, 2);
    killer.engage(mob);
    mob.aggro.aggroPlayer(killer);
    world.handleDamage(mob, killer, -10, 0);
    assert.equal(mob.isDead, true);
    assert.deepEqual(quests.map((q) => q.count), [1, 1, 0, 0, 0]);
    assert.equal(other.count, 0);
});

test('the leader can kick a member who is not in the game; leaving no party says so', (t) => {
    const { world, join } = makeWorld(t);
    const [leader, member] = [join('Leader'), join('Member')];
    const handler = leader.packetHandler.partyHandler;
    handler.handleParty([4]);
    assert.deepEqual(told(leader).slice(-1), ['PARTY_NOT_IN']);

    const party = world.party.addParty(leader, member);
    party.players.push('Ghost'); // in the party's list only
    handler.handleParty([2, 'ghost']);
    assert.deepEqual(party.players, ['Leader', 'Member']);
    handler.handleParty([2, 'Nobody']);
    assert.deepEqual(told(leader).slice(-1), ['NO_PLAYER_EXIST']);
    handler.handleParty([2, 'member']);
    assert.deepEqual([leader.party, member.party], [null, null]);
});

test('shops and other services have no quests; an NPC with none to make up says so', (t) => {
    const { map, join } = makeWorld(t);
    const p = join('Hero');
    const titleOf = (kind) => NpcData.Kinds[kind] && (NpcData.Kinds[kind].name || NpcData.Kinds[kind].uid);
    const kinds = Object.keys(NpcData.Kinds).map(Number);
    const services = ['Beginner shop', 'Bank', 'Craft', 'Enchant', 'Repair', 'Auction', 'Looks'];
    for (const title of services) {
        const npc = map.entities.addNpcStatic(kinds.find((k) => titleOf(k) === title), 168, 184);
        assert.equal(npc.entityQuests.hasQuestsFor(p), false, title);
        npc.talk(p);
    }
    assert.deepEqual([p.quests.quests.length, says(p)], [0, []]);

    const npc = map.entities.addNpcStatic(kinds.find((k) => !services.includes(titleOf(k))), 168, 184);
    npc.talk(p); // no monsters around
    assert.deepEqual([p.quests.quests.length, says(p).length], [0, 1]);
});

test('every kill quest has its monsters on its own map', async () => {
    const { readFileSync } = await import('node:fs');
    const mobAreas = (map) =>
        JSON.parse(readFileSync(new URL(`../../data/maps/${map}/entityarea.json`, import.meta.url))).mobAreas;
    const areas = mobAreas('map3').map((a) => ({
        kinds: [].concat(a.include ?? []).flatMap((x) => String(x).split(',')).map(Number),
        levels: String(a.level).split('-').map(Number)
    }));
    for (const quest of Object.values(QuestData.Data)) {
        if (quest.type !== KILL || quest.mapIndex !== 300) continue;
        const { kind, level } = quest.object;
        assert.ok(
            areas.some((a) => a.kinds.includes(kind) && a.levels[0] <= level[1] && a.levels.at(-1) >= level[0]),
            'quest ' + quest.id
        );
    }
});

test('quest gold that no longer fits in the bag goes to the bank', (t) => {
    const MAX = 999999999;
    const { map, join } = makeWorld(t);
    const p = join('Hero', { info: { gold: MAX - 10 } });
    const [id, quest] = Object.entries(QuestData.Data).find(([, q]) => QuestData.rewardGold(q, p) > 10 && !q.repeatable);
    const gold = QuestData.rewardGold(quest, p);
    const npc = map.entities.addNpcStatic(Number(Object.keys(NpcData.Kinds)[0]), 168, 184);
    p.quests.completeQuests[id] = { npcid: 1 };
    assert.equal(npc.entityQuests.giveReward(p, quest), true);
    assert.deepEqual(p.items.gold, [MAX, gold - 10]);
});
