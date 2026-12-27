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

// Where the player stands with the main story, as the gameserver sends it
// (WC_STORY, gameserver/js/quests/storyline.js): the chapter, and the NPC to see
// next. The texts are lang.json's STORY_* ones, by chapter id and NPC key.
import lang from '../data/langdata.js';

export const StoryMode = {
    FIND: 0, // go and see the NPC
    HELP: 1, // one of its quests is under way
    RETURN: 2, // its quests are done: go back to hear what it has to say
    ALL_DONE: 3 // no story left
};

// lang.json text `key` with {0}, {1}, ... filled in.
function text(key, ...vars) {
    let str = String(lang.data[key] || '');
    vars.forEach((v, i) => (str = str.split('{' + i + '}').join(String(v))));
    return str;
}

// "Chapter 1: Missing Things".
export function chapterTitle(number, id) {
    const titles = lang.data['STORY_CHAPTERS'] || {};
    return text('STORY_CHAPTER', number, titles[id] || '');
}

export default class Story {
    // data: [mode, chapter, chapters, chapterId, npcsDone, npcs, npcQuestId,
    // npcKey, npcName, level, [[x, y], ...], town]
    constructor(data) {
        this.mode = Number(data[0]);
        this.chapter = Number(data[1]);
        this.chapters = Number(data[2]);
        this.chapterId = String(data[3]);
        this.done = Number(data[4]);
        this.total = Number(data[5]);
        this.npcQuestId = Number(data[6]);
        this.npcKey = String(data[7]);
        this.npcName = String(data[8]);
        this.level = Number(data[9]); // the level to reach first, 0 if ready
        // Where to leave this map for the one the NPC is on (pixels), and whether
        // only MENU >> TOWN leads there.
        this.exits = Array.isArray(data[10]) ? data[10].map((e) => [Number(e[0]), Number(e[1])]) : [];
        this.town = Number(data[11]) === 1;
    }

    // Whether to point the player at the NPC with the story's own arrow.
    leadsTo(npcQuestId) {
        return this.mode === StoryMode.FIND && this.npcQuestId === npcQuestId;
    }

    // "Belara (Lv 13)" while the player is still below that level.
    arrowLabel() {
        return this.level > 0 ? text('STORY_LEVEL_LABEL', this.npcName, this.level) : this.npcName;
    }

    title() {
        return this.mode === StoryMode.ALL_DONE ? text('STORY_TITLE') : chapterTitle(this.chapter, this.chapterId);
    }

    // "3 of 17".
    progress() {
        return this.total > 0 ? text('STORY_PROGRESS', this.done, this.total) : '';
    }

    // What to do next, in a sentence or two.
    description() {
        if (this.mode === StoryMode.ALL_DONE) return text('STORY_ALL_DONE');
        if (this.mode === StoryMode.HELP) return text('STORY_HELP', this.npcName);
        const steps = lang.data['STORY_STEPS'] || {};
        const step = steps[this.npcKey] || this.npcName;
        let str = text('STORY_FIND', step);
        if (this.mode === StoryMode.RETURN) str = text('STORY_RETURN', this.npcName);
        else if (this.level > 0) str = text('STORY_LEVEL', this.level, step);
        return this.town ? str + ' ' + text('STORY_TOWN') : str;
    }
}
