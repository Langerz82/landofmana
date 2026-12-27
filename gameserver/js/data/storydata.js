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


// The main story, from shared/data/storyline.json: its NPCs in order, chapter by
// chapter.
//
//   {
//     "chapters": [{
//       "id": "missing",            // lang.json STORY_CHAPTERS[id] is its title
//       "gold": 500,                // paid once, when all its NPCs are done
//       "npcs": [{
//         "npc": "100:71",          // <map base index>:<entity id>, as in quest ids;
//                                   // lang.json STORY_STEPS[npc] says where to find it
//         "name": "Halius",         // for people reading the file; not used
//         "level": 1                // the level the player is advised to have
//       }, ...]
//     }, ...],
//     "locks": { "<quest id>": ["<chapter id>", ...] }
//   }                               // not offered until those chapters' other NPCs are done
//
// How far a player is in it: quests/storyline.js.

import StoryJson from '../../shared/data/storyline.json' with { type: 'json' };
import { Types } from '../core/common.js';
import { G_NPC_QUEST_ID_MAP_OFFSET } from '../core/constants.js';

// The highest level a character can reach: never advise more than that.
const MAX_LEVEL = Types.expForLevel.length;

function buildNpc(entry, chapter) {
    const [mapIndex, entityId] = String(entry.npc).split(':').map(Number);
    return {
        key: String(entry.npc),
        mapIndex,
        entityId,
        npcQuestId: mapIndex * G_NPC_QUEST_ID_MAP_OFFSET + entityId,
        level: Math.min(parseInt(entry.level, 10) || 0, MAX_LEVEL),
        chapter
    };
}

export function buildStory(json) {
    const story = { chapters: [], npcs: [], byNpcQuestId: new Map(), locks: json.locks || {} };
    (json.chapters || []).forEach(function (c, index) {
        const chapter = { id: String(c.id), index, gold: parseInt(c.gold, 10) || 0, npcs: [] };
        for (const entry of c.npcs || []) {
            const npc = buildNpc(entry, chapter);
            chapter.npcs.push(npc);
            story.npcs.push(npc);
            story.byNpcQuestId.set(npc.npcQuestId, npc);
        }
        story.chapters.push(chapter);
    });
    return story;
}

export const Data = buildStory(StoryJson);

export function storyNpc(npcQuestId) {
    return Data.byNpcQuestId.get(Number(npcQuestId)) || null;
}

export default { Data, buildStory, storyNpc };
