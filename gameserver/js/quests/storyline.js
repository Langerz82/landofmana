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


// How far a player is in the main story (data/storydata.js,
// shared/data/storyline.json), and what follows from that: who to see next and
// how to get there, what an NPC says when it's done with them, which quests are
// still locked, and each chapter's reward.
//
// It all follows from the quests a player has completed, so nothing about the
// story itself is saved with a character -- except a "chapter" mark on one of a
// finished chapter's completed quests, once its gold has been paid.
//
// An NPC is done once the player has finished all its quests (repeatable ones
// aside) and collected their rewards. Quests can still be done in any order:
// the story only points at the first NPC that isn't done.

import { Types } from '../core/common.js';
import QuestData from '../data/questdata.js';
import { Data as Story, storyNpc } from '../data/storydata.js';
import { mapBaseIndex } from '../map/mapgroup.js';
import { parseQuestId } from './questid.js';
import QuestText, { getQuestNpc } from './questtext.js';

const QuestStatus = Types.QuestStatus;

// Where the player stands with the story's current NPC (WC_STORY).
export const StoryMode = {
    FIND: 0, // go and see it
    HELP: 1, // one of its quests is under way
    RETURN: 2, // its quests are done: go back to hear what it has to say
    ALL_DONE: 3 // no story left
};

// ---- How far a player is

// The quests that count towards an NPC being done.
function questsOf(mapIndex, entityId) {
    return QuestData.questsForNpc(mapIndex, entityId).filter(
        (id) => !QuestData.Data[id].repeatable
    );
}

function activeQuest(player, id) {
    return player.quests.quests.find((q) => Number(q.id) === Number(id)) || null;
}

function isQuestDone(player, id) {
    const def = QuestData.Data[id];
    const done = player.quests.completeQuests[id];
    if (done) return Object.hasOwn(done, 'reward') || !QuestData.hasReward(def);
    // Too high a level to be offered it any more (Guide Aria's lessons).
    return def.maxLevel > 0 && player.level > def.maxLevel && !activeQuest(player, id);
}

// `finishing`: the id of a quest that is being completed right now.
function isNpcDone(player, npc, finishing) {
    return questsOf(npc.mapIndex, npc.entityId).every(
        (id) => Number(id) === Number(finishing) || isQuestDone(player, id)
    );
}

function isChapterDone(player, chapter) {
    return chapter.npcs.every((npc) => isNpcDone(player, npc));
}

// The NPC to see next: the first one on the map the player is on (the King's
// Country and the Blank each have their own part of the story) that isn't
// done, else the first one anywhere. null once they all are.
function nextNpc(player) {
    const open = Story.npcs.filter((npc) => !isNpcDone(player, npc));
    if (open.length === 0) return null;
    const here = player.map ? mapBaseIndex(player.map.index) : -1;
    return open.find((npc) => npc.mapIndex === here) || open[0];
}

// ---- Locked quests

// The first NPC still to be helped before quest `id` is offered, or null if
// nothing is in the way.
function lockedBy(player, id) {
    const chapters = Story.locks[id];
    if (!chapters) return null;
    const owner = parseQuestId(id);
    for (const chapter of Story.chapters) {
        if (!chapters.includes(chapter.id)) continue;
        for (const npc of chapter.npcs) {
            if (owner && npc.mapIndex === owner.mapIndex && npc.entityId === owner.entityId) continue;
            if (!isNpcDone(player, npc)) return npc;
        }
    }
    return null;
}

export function isLocked(player, id) {
    return lockedBy(player, id) !== null;
}

// What an NPC says instead of offering a quest that's still locked: the lang
// path (QUESTS_LOCKED[id]) and the name of who needs help first. null if its
// next quest isn't locked.
export function lockedSpeech(player, quests) {
    for (const id in quests) {
        if (player.quests.completeQuests[id] || activeQuest(player, id)) continue;
        const by = lockedBy(player, id);
        if (!by) continue;
        const path = ['QUESTS_LOCKED', String(id)];
        if (QuestText.getLineCount(path) === 0) return null;
        const npc = getQuestNpc(by.npcQuestId);
        return { path, vars: [npc ? npc.name : ''] };
    }
    return null;
}

// ---- What an NPC says when its last quest is done

// lang.json NO_MORE_QUESTS[<map>][<id>], which sends the player on to the next
// NPC; null if it has none of its own.
export function signOffPath(mapIndex, entityId) {
    const path = ['NO_MORE_QUESTS', String(mapIndex), String(entityId)];
    return QuestText.getLineCount(path) > 0 ? path : null;
}

// The sign-off that follows straight on from the "thank you" of `quest`, an
// item quest being handed in to its NPC: its last one, with no reward still
// to collect. null otherwise.
export function signOffAfter(player, quest) {
    if (Number(quest.type) !== Types.QuestType.GETITEMKIND) return null;
    const def = QuestData.Data[quest.id];
    const owner = def && parseQuestId(quest.id);
    if (!owner || QuestData.hasReward(def)) return null;
    if (!isNpcDone(player, owner, quest.id)) return null;
    return signOffPath(owner.mapIndex, owner.entityId);
}

// Whether the player has just finished with a story NPC that still has its
// sign-off to say (a last quest completed out in the field).
export function owesSignOff(player, npcQuestId) {
    const npc = storyNpc(npcQuestId);
    return !!npc && isNpcDone(player, npc) && signOffPath(npc.mapIndex, npc.entityId) !== null;
}

// ---- Chapter rewards

// The chapters the player has finished and not been paid for, now marked as
// paid. The mark goes on one of the chapter's completed quests, which are
// saved with the character as they are.
export function claimChapters(player) {
    const complete = player.quests.completeQuests;
    const claimed = [];
    for (const chapter of Story.chapters) {
        if (!isChapterDone(player, chapter)) continue;
        const entries = chapter.npcs
            .flatMap((npc) => questsOf(npc.mapIndex, npc.entityId))
            .map((id) => complete[id])
            .filter(Boolean);
        if (entries.length === 0 || entries.some((e) => e.chapter)) continue;
        entries[0].chapter = 1;
        claimed.push(chapter);
    }
    return claimed;
}

// ---- The way there

// Interiors (map1/map1_int) only lead back out, so they are never on the way.
function isInterior(map) {
    return /_int$/.test(String(map.name));
}

const worldX = (map, x) => (map.offsetX || 0) + x;

function doorsTo(map, id) {
    return (map.doors || []).filter((d) => Number(d.tmap) === Number(id));
}

// The maps from `from` to `to`, both included: the fewest doors. null if
// there's no way.
function mapPath(maps, from, to) {
    const cameFrom = new Map([[from, null]]);
    const queue = [from];
    while (queue.length > 0) {
        const map = queue.shift();
        if (map === to) {
            const path = [];
            for (let m = to; m; m = cameFrom.get(m)) path.unshift(m);
            return path;
        }
        for (const door of map.doors || []) {
            const next = maps[door.tmap];
            if (!next || cameFrom.has(next) || (isInterior(next) && next !== to)) continue;
            cameFrom.set(next, map);
            queue.push(next);
        }
    }
    return null;
}

// Where the player leaves their map to get to `npc` on another one: [[x, y], ...]
// in pixels on their own map. Empty if the NPC is on the same map. There's more
// than one inside houses, which share a map: the client uses the one in the
// room the player is in. null if no doors lead there (the King's Country has
// none out): the player has to use MENU >> TOWN.
export function exitsTowards(player, npc) {
    const from = player.map;
    if (!npc || !npc.map || !from || npc.map === from) return [];
    const maps = (player.world && player.world.maps) || {};
    const centre = (d) => [Math.round(d.x + d.width / 2), Math.round(d.y + d.height / 2)];
    if (isInterior(from)) {
        const out = (from.doors || []).filter((d) => maps[d.tmap] && !isInterior(maps[d.tmap]));
        if (!out.some((d) => mapPath(maps, maps[d.tmap], npc.map))) return null;
        return out.map(centre);
    }

    const path = mapPath(maps, from, npc.map);
    if (!path) return null;
    const doors = doorsTo(from, path[1].index);
    // The long edge between two parts of a map can be crossed anywhere: aim
    // for the spot in line with where the way leads after it.
    let aim = worldX(npc.map, npc.x);
    for (let i = 1; i + 1 < path.length; i++) {
        const door = doorsTo(path[i], path[i + 1].index)[0];
        if (!door.rel) {
            aim = worldX(path[i], door.x + door.width / 2);
            break;
        }
    }
    return doors.map((d) =>
        d.rel
            ? [
                  Math.round(Math.min(Math.max(aim - (from.offsetX || 0), d.x), d.x + d.width - 1)),
                  Math.round(d.y + d.height / 2)
              ]
            : centre(d)
    );
}

// ---- The player's place in the story, as sent to the client

// null if there is no story to tell. Otherwise see Messages.Story.
export function storyState(player) {
    if (Story.npcs.length === 0) return null;
    const count = Story.chapters.length;

    const owed = storyNpc(player.quests.signOffDue);
    const npc = owed || nextNpc(player);
    if (!npc)
        return { mode: StoryMode.ALL_DONE, chapter: count, chapters: count, chapterId: Story.chapters.at(-1).id };

    const entity = getQuestNpc(npc.npcQuestId);
    let mode = StoryMode.FIND;
    if (owed) mode = StoryMode.RETURN;
    else if (
        questsOf(npc.mapIndex, npc.entityId).some((id) => {
            const q = activeQuest(player, id);
            return q && q.status !== QuestStatus.COMPLETE;
        })
    )
        mode = StoryMode.HELP;

    const exits = exitsTowards(player, entity);
    return {
        mode,
        chapter: npc.chapter.index + 1,
        chapters: count,
        chapterId: npc.chapter.id,
        done: npc.chapter.npcs.filter((n) => isNpcDone(player, n)).length,
        total: npc.chapter.npcs.length,
        npcQuestId: npc.npcQuestId,
        npcKey: npc.key,
        npcName: entity ? entity.name : '',
        // the level to reach first; 0 if the player is ready
        level: mode === StoryMode.FIND && npc.level > player.level ? npc.level : 0,
        exits: exits || [],
        town: exits === null
    };
}

export default {
    StoryMode,
    isLocked,
    lockedSpeech,
    signOffPath,
    signOffAfter,
    owesSignOff,
    claimChapters,
    exitsTowards,
    storyState
};
