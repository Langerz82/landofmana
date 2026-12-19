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

//import Utils from "../utils.js";
import fs from 'fs';
import { fileURLToPath } from 'url';
import Quest, { getQuestObject } from '../quest.js';
import QuestsJson from '../../shared/data/quests.json' with { type: 'json' };
import { G_DEBUG, G_NPC_QUEST_ID_MAP_OFFSET } from '../constants.js';
import { parseQuestId } from '../questid.js';

// The same file as the import above, for addQuest() to write to.
const QUESTS_FILE = fileURLToPath(
    new URL('../../shared/data/quests.json', import.meta.url)
);

const QuestData = {};
// "<map index>:<entity id>" -> that NPC's quest ids, in quest-number order.
const QuestsByNpc = {};

// Builds the server's quest object for one quests.json entry and registers it
// in QuestData.
// A quest's "level" -> [minLevel, maxLevel] (0 = no limit at that end).
function levelRange(level) {
    if (Array.isArray(level))
        return [parseInt(level[0], 10) || 0, parseInt(level[1], 10) || 0];
    return [parseInt(level, 10) || 0, 0];
}

function buildQuest(id, data) {
    // PERF: module-load-time only (once per quest) -- gated behind G_DEBUG
    // for consistency with the same fix applied elsewhere.
    if (G_DEBUG) console.info('data:' + JSON.stringify(data));
    const quest = {};
    quest.id = id;
    // The NPC a quest belongs to is in its id (questid.js): its map's base index and
    // entity id -- not an NPC kind, which every NPC of the same look shares.
    // npcQuestId is that NPC's own (npcmove.js / npcstatic.js).
    const owner = parseQuestId(id);
    if (!owner)
        console.warn('QuestData: quest id ' + id + ' is not a static quest id (questid.js) -- no NPC will offer it.');
    quest.mapIndex = owner ? owner.mapIndex : -1;
    quest.entityId = owner ? owner.entityId : -1;
    quest.npcQuestId = owner
        ? owner.mapIndex * G_NPC_QUEST_ID_MAP_OFFSET + owner.entityId
        : -1;
    quest.raw = data;
    quest.type = data.type;
    quest.level = data.level;
    quest.data1 = data.data1 || 0;
    quest.data2 = data.data2 || 0;
    quest.count = 0;
    quest.status = 0;
    quest.gold = data.gold || 0;
    // Extra gold per player level, worked out when the reward is handed
    // over (rewardGold() below), e.g. 100 -> 100 * level.
    quest.goldPerLevel = data.goldPerLevel || 0;
    // Offered again once its reward has been collected
    // (entityquests.js giveReward()).
    quest.repeatable = !!data.repeatable;
    // Player levels the quest can be taken at (canTake() below), from its
    // "level": a number is the lowest level (0 = any), [min, max] a range,
    // both ends included (0 = no limit at that end) -- the same shapes as an
    // objective's level. Only checked when it's offered/accepted: a quest
    // already taken can still be finished outside them.
    const range = levelRange(data.level);
    quest.minLevel = range[0];
    quest.maxLevel = range[1];
    quest.reward = data.reward || [];
    quest.expMultiplier = data.expMultiplier || 1;

    // FIX: was passing `data.object.level` (a 2-element [low, high] array,
    // e.g. [3,5] -- see shared/data/quests.json) as a single element of the
    // outer array, producing a 5-element array. getQuestObject() (quest.js)
    // branches on `arr.length === 5` for that shape and does
    // `self.level = [parseInt(arr[4], 10), 99]` -- parseInt() on an array
    // argument coerces it via .toString() first (`[3,5]` -> "3,5" ->
    // parseInt -> 3), so the authored upper bound was silently discarded
    // and every quest's level ceiling became 99 instead of its real value.
    // Spreading the level array into the outer array instead produces a
    // proper 6-element array, which hits getQuestObject()'s 6-arg branch
    // and reads both bounds correctly.
    if (data.object) {
        quest.object = getQuestObject([
            data.object.type,
            data.object.kind,
            data.object.count || 0,
            data.object.chance || 0,
            ...(data.object.level || [0, 99])
        ]);
    }
    if (data.object2) {
        quest.object2 = getQuestObject([
            data.object2.type,
            data.object2.kind,
            data.object2.count || 0,
            data.object2.chance || 0,
            ...(data.object2.level || [0, 99])
        ]);
    }

    const questObject = Object.assign(new Quest(), quest);
    questObject.data = quest;

    QuestData[quest.id] = questObject;
    if (owner) {
        const key = owner.mapIndex + ':' + owner.entityId;
        const list = (QuestsByNpc[key] = QuestsByNpc[key] || []);
        if (!list.includes(String(id))) list.push(String(id));
        list.sort((a, b) => parseQuestId(a).number - parseQuestId(b).number);
    }
    return questObject;
}

// The quest ids an NPC offers (its map index and entity id), in order.
export function questsForNpc(mapIndex, entityId) {
    return (QuestsByNpc[mapIndex + ':' + entityId] || []).slice();
}

for (const id in QuestsJson) buildQuest(id, QuestsJson[id]);

// Adds a new authored quest (the admin /addquest command): registers it now,
// so it works without a restart, and appends it to shared/data/quests.json,
// leaving the rest of the file exactly as it is. Returns the quest object.
export function addQuest(id, data) {
    id = String(id);
    if (QuestData[id]) throw new Error('quest ' + id + ' already exists');
    const raw = fs.readFileSync(QUESTS_FILE, 'utf8');
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const end = raw.lastIndexOf('}');
    if (end < 0) throw new Error('unexpected format in ' + QUESTS_FILE);
    const body = raw.slice(0, end).replace(/\s+$/, '');
    const entry = JSON.stringify(data, null, '\t').split('\n').join(eol + '\t');
    const sep = body.endsWith('{') ? '' : ',';
    const text =
        body + sep + eol + '\t"' + id + '": ' + entry + eol + raw.slice(end);
    JSON.parse(text); // never write a file the server couldn't read back
    fs.writeFileSync(QUESTS_FILE, text);
    QuestsJson[id] = data;
    return buildQuest(id, data);
}

// Whether quest definition `def` hands out anything (gold or items) -- i.e.
// the player has to go back to its NPC once it's complete.
export function hasReward(def) {
    if (!def) return false;
    return (
        def.gold > 0 ||
        def.goldPerLevel > 0 ||
        (def.reward || []).length > 0
    );
}

// Whether `player`'s level lets them take quest definition `def`
// (its "level": minLevel / maxLevel; 0 = no limit).
export function canTake(def, player) {
    if (!def || !player) return false;
    const level = parseInt(player.level, 10) || 1;
    if (def.minLevel > 0 && level < def.minLevel) return false;
    if (def.maxLevel > 0 && level > def.maxLevel) return false;
    return true;
}

// The gold quest definition `def` gives `player` (flat gold plus
// goldPerLevel * the player's level when they collect it).
export function rewardGold(def, player) {
    if (!def) return 0;
    const gold = parseInt(def.gold, 10) || 0;
    const perLevel = parseInt(def.goldPerLevel, 10) || 0;
    return gold + perLevel * (player ? parseInt(player.level, 10) || 1 : 1);
}

//console.info(QuestData);
export const Data = QuestData;

export default { Data, addQuest, questsForNpc, hasReward, rewardGold, canTake };
