// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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


// The main story (quests/storyline.js, shared/data/storyline.json).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeWorld } from '../helpers/gameworld.js';
import { Types } from '../../js/core/common.js';
import NpcMoveCallback from '../../js/callbacks/npcmovecallback.js';
import NpcMove from '../../js/entity/npcmove.js';
import QuestData from '../../js/data/questdata.js';
import { Data as Story } from '../../js/data/storydata.js';
import Storyline, { StoryMode } from '../../js/quests/storyline.js';
import { pack } from '../../shared/js/packets.js';

const M = Types.Messages;
const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const lang = json('../../../shared/data/lang.json').EN;
const names = json('../../data/npc_names.json');
const placed = {};
for (const [base, map] of [[100, 'map1'], [200, 'map2'], [300, 'map3']])
    for (const e of json(`../../data/maps/${map}/entity.json`))
        if (e.type !== 'mob') placed[base + ':' + e.id] = { ...e, name: e.name || names[e.kind % names.length] };

const HALIUS = [71, '1010000007101', '1010000007102'];

// A player on map1 (index 103), with some of the story's real NPCs around.
function setUp(t, parts) {
    const { world, map, join } = makeWorld(t);
    const p = join('Hero', parts);
    Object.assign(map, { id: 103, index: 103, baseIndex: 100, name: 'map1/map1_3_0' });
    world.maps = { 103: map };
    world.npcMoveCallback = new NpcMoveCallback();
    p.setMap(map);
    const npc = (id) => new NpcMove(id, placed['100:' + id].kind, 168, 184, map);
    const packets = () => map.entities.broadcaster.packets.get(p.id);
    const says = () => packets().filter((m) => m[0] === M.WC_SPEECH).map((m) => m[2].map(String));
    return { world, map, p, npc, packets, says };
}
const finish = (...ids) => Object.fromEntries(ids.flat().map((id) => [id, { npcid: 1, reward: 1 }]));
const questsOf = (npc) => QuestData.questsForNpc(npc.mapIndex, npc.entityId);

test('every NPC of the story is on its map, has quests and all its texts', () => {
    const file = json('../../../shared/data/storyline.json');
    const entries = file.chapters.flatMap((c) => c.npcs);
    assert.equal(new Set(entries.map((e) => e.npc)).size, entries.length);
    for (const c of file.chapters) assert.ok(lang.STORY_CHAPTERS[c.id], c.id);
    entries.forEach((e, i) => {
        const [map, id] = e.npc.split(':');
        assert.equal(placed[e.npc] && placed[e.npc].name, e.name, e.npc);
        assert.ok(QuestData.questsForNpc(Number(map), Number(id)).length > 0, e.npc);
        assert.ok(lang.STORY_STEPS[e.npc].includes(e.name), e.npc);
        // Its sign-off names whoever comes next (the other maps' stories are reached
        // through a gate or door instead).
        const next = entries[i + 1];
        if (next && next.npc.split(':')[0] === map)
            assert.ok(JSON.stringify(lang.NO_MORE_QUESTS[map][id]).includes(next.name), e.name + ' -> ' + next.name);
    });
    for (const id in file.locks) {
        assert.ok(QuestData.Data[id] && lang.QUESTS_LOCKED[id], id);
        for (const c of file.locks[id]) assert.ok(file.chapters.some((x) => x.id === c), c);
    }
});

test('the story points at the first NPC not done, and says when the player needs levels first', (t) => {
    const { p } = setUp(t);
    let s = Storyline.storyState(p);
    assert.deepEqual([s.npcKey, s.mode, s.chapter, s.done, s.level], ['100:237', StoryMode.FIND, 1, 0, 0]);
    // Aria's repeatable quest doesn't hold the story up.
    p.quests.completeQuests = finish(questsOf(Story.npcs[0]).filter((id) => !QuestData.Data[id].repeatable));
    assert.equal(Storyline.storyState(p).npcKey, '100:71');
    p.quests.completeQuests = { ...p.quests.completeQuests, ...finish(HALIUS.slice(1)) };
    s = Storyline.storyState(p);
    assert.deepEqual([s.npcKey, s.level, s.done], ['100:74', 2, 2]);
    p.level = 2;
    assert.equal(Storyline.storyState(p).level, 0);
    for (const npc of Story.npcs) assert.ok(npc.level >= 1 && npc.level <= Types.expForLevel.length, npc.key);
    p.quests.completeQuests = finish(Story.npcs.flatMap(questsOf));
    assert.equal(Storyline.storyState(p).mode, StoryMode.ALL_DONE);
});

test('handing in the last quest goes straight on to the sign-off', (t) => {
    const { p, npc, packets } = setUp(t, { info: { completeQuests: finish(HALIUS[1]) } });
    const halius = npc(HALIUS[0]);
    halius.entityQuests.acceptQuest(p, HALIUS[2]);
    const quest = p.quests.quests[0];
    assert.equal(Storyline.storyState(p).mode, StoryMode.FIND); // Aria is first
    quest.count = quest.object2.count;
    p.items.inventory.hasItems = () => true;
    p.items.inventory.removeItemKind = () => {};
    quest.status = Types.QuestStatus.INPROGRESS;
    halius.talk(p);
    const text = packets().filter((m) => m[0] === M.WC_QUEST).at(-1)[14];
    assert.deepEqual([text.next, text.story], [['NO_MORE_QUESTS', '100', '71'], 1]);
    assert.equal(p.quests.signOffDue, null);
});

test('a last quest finished in the field sends the player back for the sign-off, once', (t) => {
    const { p, npc, says } = setUp(t, { info: { completeQuests: finish(HALIUS[2]) } });
    const halius = npc(HALIUS[0]);
    halius.entityQuests.acceptQuest(p, HALIUS[1]);
    p.quests.completeQuest(p.quests.quests[0], 0);
    let s = Storyline.storyState(p);
    assert.deepEqual([s.npcKey, s.mode], ['100:71', StoryMode.RETURN]);
    halius.talk(p);
    assert.deepEqual(says().at(-1), ['NO_MORE_QUESTS', '100', '71']);
    s = Storyline.storyState(p);
    assert.deepEqual([s.npcKey, s.mode], ['100:237', StoryMode.FIND]);
});

test('after a reward the NPC goes on to its sign-off, even if the player skips ahead', (t) => {
    const { p, npc, says, map } = setUp(t);
    const aria = npc(237);
    const lessons = questsOf(Story.npcs[0]).filter((id) => !QuestData.Data[id].repeatable);
    p.quests.completeQuests = finish(lessons);
    delete p.quests.completeQuests[lessons.at(-1)].reward;
    t.mock.method(map.entities, 'getEntityById', () => aria);
    aria.talk(p);
    assert.deepEqual(says().at(-1), ['QUESTS_REWARD']);
    assert.equal(Storyline.storyState(p).mode, StoryMode.RETURN);
    p.packetHandler.worldActionHandler.handleQuest([aria.id, 0, 1]);
    assert.deepEqual(says().at(-1), ['NO_MORE_QUESTS', '100', '237']);
    assert.equal(p.quests.pendingOffer, null);
    assert.equal(p.quests.signOffDue, null);
});

test('a locked quest waits for the rest of its chapters', (t) => {
    const { p } = setUp(t);
    p.level = 50;
    const [id, chapters] = Object.entries(Story.locks)[0];
    const needed = Story.chapters.filter((c) => chapters.includes(c.id)).flatMap((c) => c.npcs);
    const owner = needed.find((n) => questsOf(n).includes(id));
    const quests = Object.fromEntries(questsOf(owner).map((q) => [q, QuestData.Data[q]]));
    p.quests.completeQuests = finish(questsOf(owner).filter((q) => q !== id));
    assert.equal(Storyline.isLocked(p, id), true);
    assert.deepEqual(Storyline.lockedSpeech(p, quests).path, ['QUESTS_LOCKED', id]);
    p.quests.completeQuests = finish(needed.flatMap(questsOf).filter((q) => q !== id));
    assert.equal(Storyline.isLocked(p, id), false);
    assert.equal(Storyline.lockedSpeech(p, quests), null);
});

test('a chapter pays once, also after logging in again', (t) => {
    const chapter = Story.chapters[1];
    const { p } = setUp(t, { info: { completeQuests: finish(chapter.npcs.flatMap(questsOf)) } });
    const sent = [];
    p.sendPlayer = (m) => sent.push(pack(m.serialize()));
    const gold = p.items.gold[0];
    p.quests.claimChapters();
    p.quests.claimChapters();
    assert.equal(p.items.gold[0] - gold, chapter.gold);
    assert.deepEqual(sent.filter((m) => m[0] === M.WC_STORY), [[M.WC_STORY, 2, 2, chapter.id, chapter.gold]]);
    p.quests.completeQuests = JSON.parse(JSON.stringify(p.quests.completeQuests));
    assert.deepEqual(Storyline.claimChapters(p), []);
});

test('the way to an NPC on another map: along the edge towards it, never through a house', () => {
    const edge = (tmap, y) => ({ tmap, rel: true, x: 0, y, width: 1600, height: 16 });
    const door = (tmap, x, y) => ({ tmap, rel: false, x, y, width: 16, height: 16 });
    const maps = {
        100: { index: 100, name: 'map1/a', offsetX: 0, doors: [edge(101, 800), door(104, 32, 32), door(300, 400, 80)] },
        101: { index: 101, name: 'map1/b', offsetX: 0, doors: [edge(100, 0), door(104, 64, 64)] },
        104: { index: 104, name: 'map1/map1_int', offsetX: 0, doors: [door(100, 16, 16), door(101, 160, 16)] },
        200: { index: 200, name: 'map2', offsetX: 0, doors: [] },
        300: { index: 300, name: 'map3', offsetX: 0, doors: [] }
    };
    const exits = (from, to, x) => Storyline.exitsTowards({ map: maps[from], world: { maps } }, { map: maps[to], x });
    assert.deepEqual(exits(100, 100, 500), []);
    assert.deepEqual(exits(100, 101, 500), [[500, 808]]);
    assert.deepEqual(exits(101, 300, 9), [[408, 8]]); // in line with the door after it
    assert.deepEqual(exits(104, 101, 9), [[24, 24], [168, 24]]);
    assert.equal(exits(200, 100, 9), null);
});
