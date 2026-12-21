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

// Admin commands for NPCs and their quests: /select and /addquest. Mixed
// into AdminCommands (packets/admincommands.js).

import { G_TILESIZE } from '../../core/constants.js';
import { Types } from '../../core/common.js';
import MobData from '../../data/mobdata.js';
import NodeData from '../../data/nodedata.js';
import ItemLootData from '../../data/itemlootdata.js';
import QuestData, { addQuest } from '../../data/questdata.js';
import {
    QUEST_STATIC,
    MAX_QUESTS_PER_NPC,
    questIdPrefix,
    makeQuestId
} from '../../quests/questid.js';
import { ADDQUEST_USAGE, parseArgs } from './adminutil.js';

const QUEST_TYPES = new Set(['npcmove', 'npcstatic']);

const SELECT_RANGE_TILES = 5;

// Splits "mob 5 name=\"Old Bob\" level=10 o=l" into positional words
// (["mob", "5"]) and key=value options ([["name","Old Bob"], ...]).
// Values may be wrapped in "double" or 'single' quotes to include spaces;
// key="" (or key=) gives an empty value.
// Types.EntityTypes id -> its name in lower case ("mob", "npcstatic", ...).
function entityTypeName(type) {
    for (const name in Types.EntityTypes) {
        if (Types.EntityTypes[name] === type) return name.toLowerCase();
    }
    return 'entity';
}

export default class QuestCommands {
    // The NPC /addquest works on: the one picked with /select (if it's still
    // there), else the nearest NPC from entity.json. Only entity.json NPCs:
    // their entity id is fixed, and quest ids are built from it.
    // Returns { npc } or { error } -- if something else is selected (a mob, a
    // map-file NPC...), says so rather than quietly using another NPC.
    selectedNpc() {
        const p = this.player;
        const store = this.store();
        if (!store) return { error: 'You are not on a map with placed entities.' };
        if (p.adminSelection && p.adminSelection.map === p.map) {
            const e = p.map.entities.getEntityById(p.adminSelection.id);
            if (e) {
                if (this.isQuestNpc(store, e)) return { npc: e };
                return {
                    error:
                        'The selected entity (' + this.describeEntity(store, e) +
                        ') is not an NPC from this map\'s entity.json, so it can\'t have quests.'
                };
            }
        }
        const npc = this.nearestQuestNpc(store);
        if (npc) return { npc };
        return {
            error:
                'Select an NPC first with /select (or click one), or stand within ' +
                SELECT_RANGE_TILES +
                ' tiles of one from entity.json.'
        };
    }
    // "mob kind 5 "Rat" (entity id 812, level 20)" -- for any entity.
    describeEntity(store, entity) {
        const rec = store && store.byEntityId.get(entity.id);
        const typeName = rec ? rec.type : entityTypeName(entity.type);
        return (
            typeName +
            ' kind ' +
            entity.kind +
            (entity.name ? ' "' + entity.name + '"' : '') +
            ' (entity id ' +
            entity.id +
            (entity.level ? ', level ' + entity.level : '') +
            (rec ? ', in entity.json' : '') +
            ')'
        );
    }
    isQuestNpc(store, entity) {
        const rec = store.byEntityId.get(entity.id);
        return !!rec && QUEST_TYPES.has(rec.type);
    }
    nearestQuestNpc(store) {
        const p = this.player;
        const max = SELECT_RANGE_TILES * G_TILESIZE;
        let best = null;
        let bestDist = Infinity;
        for (const [id, rec] of store.byEntityId) {
            if (!QUEST_TYPES.has(rec.type)) continue;
            const e = p.map.entities.getEntityById(id);
            if (!e) continue;
            const d = Math.max(Math.abs(e.x - p.x), Math.abs(e.y - p.y));
            if (d <= max && d < bestDist) {
                best = e;
                bestDist = d;
            }
        }
        return best;
    }
    describeNpc(store, entity) {
        const rec = store.byEntityId.get(entity.id);
        const quests = QuestData.questsForNpc(entity.questMapIndex, entity.id);
        return (
            rec.type +
            ' "' +
            entity.name +
            '" (entity id ' +
            entity.id +
            ') -- ' +
            (quests.length
                ? quests.length + ' quest(s): ' + quests.join(', ')
                : 'no quests')
        );
    }
    handleSelect(args) {
        const p = this.player;
        const store = this.store();
        if (!store) {
            this.reply('You are not on a map with placed entities.');
            return;
        }
        let entity;
        const idArg = args.split(/\s+/)[0];
        if (idArg) {
            if (!/^\d+$/.test(idArg)) {
                this.reply('Usage: /select [entityId]');
                return;
            }
            entity = p.map.entities.getEntityById(parseInt(idArg, 10));
            if (!entity) {
                this.reply('No entity ' + idArg + ' on this map.');
                return;
            }
        } else {
            entity = this.nearestQuestNpc(store);
            if (!entity) {
                this.reply(
                    'No entity.json NPC within ' +
                        SELECT_RANGE_TILES +
                        ' tiles. Use /spawnlist to find ids.'
                );
                return;
            }
        }
        p.adminSelection = { map: p.map, id: entity.id };
        this.reply(
            'Selected ' +
                (this.isQuestNpc(store, entity)
                    ? this.describeNpc(store, entity)
                    : this.describeEntity(store, entity)) +
                '.'
        );
    }
    handleAddQuest(args) {
        const p = this.player;
        const sel = this.selectedNpc();
        if (sel.error) {
            this.reply(sel.error);
            return;
        }
        const npc = sel.npc;

        const parsed = parseArgs(args);
        if (parsed.error) {
            this.reply(parsed.error);
            return;
        }
        const pos = parsed.positional;
        const opts = {};
        for (const [k, v] of parsed.options) opts[k.toLowerCase()] = v;
        const int = (v) => (/^\d+$/.test(String(v)) ? parseInt(v, 10) : NaN);
        const kind = String(pos[0] || '').toLowerCase();

        const data = { type: 0, level: 0 };
        let what;
        if (kind === 'kill') {
            const mobKind = int(pos[1]);
            const count = int(pos[2]);
            if (!MobData.Kinds[mobKind]) return this.reply('No mob with kind id ' + pos[1] + '. ' + ADDQUEST_USAGE);
            if (!(count >= 1 && count <= 999)) return this.reply('count must be 1-999. ' + ADDQUEST_USAGE);
            data.type = Types.QuestType.KILLMOBKIND;
            data.object = { type: Types.EntityTypes.MOB, kind: mobKind, count };
            what = 'kill ' + count + ' ' + MobData.Kinds[mobKind].key;
        } else if (kind === 'get') {
            const mobKind = int(pos[1]);
            const lootKind = int(pos[2]);
            const count = int(pos[3]);
            const chance = opts.chance !== undefined ? int(opts.chance) : 20;
            if (!MobData.Kinds[mobKind]) return this.reply('No mob with kind id ' + pos[1] + '. ' + ADDQUEST_USAGE);
            if (!ItemLootData.ItemLoot[lootKind]) return this.reply('No loot item with kind id ' + pos[2] + '. ' + ADDQUEST_USAGE);
            if (!(count >= 1 && count <= 99)) return this.reply('count must be 1-99. ' + ADDQUEST_USAGE);
            if (!(chance >= 1 && chance <= 100)) return this.reply('chance must be 1-100.');
            data.type = Types.QuestType.GETITEMKIND;
            data.object = { type: Types.EntityTypes.MOB, kind: mobKind };
            data.object2 = { type: Types.EntityTypes.ITEMLOOT, kind: lootKind, count, chance };
            what = 'get ' + count + ' ' + ItemLootData.ItemLoot[lootKind].name + ' from ' + MobData.Kinds[mobKind].key;
        } else if (kind === 'use') {
            const nodeKind = int(pos[1]);
            const count = int(pos[2]);
            if (!(nodeKind >= 0)) return this.reply('nodeKind must be a whole number. ' + ADDQUEST_USAGE);
            if (!NodeData.isNode(nodeKind)) return this.reply('No node with kind id ' + nodeKind + '.');
            if (!(count >= 1 && count <= 999)) return this.reply('count must be 1-999. ' + ADDQUEST_USAGE);
            data.type = Types.QuestType.USENODE;
            data.object = { type: Types.EntityTypes.NODE, kind: nodeKind, count };
            what = 'use ' + count + ' ' + NodeData.Kinds[nodeKind].name;
        } else {
            this.reply(ADDQUEST_USAGE);
            return;
        }
        if (opts.gold !== undefined) {
            const gold = int(opts.gold);
            if (!(gold >= 0)) return this.reply('gold must be a whole number.');
            data.gold = gold;
        }
        if (opts.exp !== undefined) {
            const exp = Number(opts.exp);
            if (!(exp > 0 && exp <= 100)) return this.reply('exp (XP multiplier) must be above 0 and at most 100.');
            data.expMultiplier = exp;
        }
        // level=10 (lowest level) or level=10-20 (a range), saved as the
        // quest's "level": 10 or [10, 20] (data/questdata.js).
        if (opts.level !== undefined && opts.level !== '') {
            const m = /^(\d+)(?:-(\d+))?$/.exec(String(opts.level).trim());
            if (!m) return this.reply('level= must be a level or a range, e.g. level=10 or level=10-20.');
            const min = int(m[1]);
            const max = m[2] !== undefined ? int(m[2]) : 0;
            if (!(min <= 999 && max <= 999) || (max && max < min))
                return this.reply('level must be 0-999, and a range low-high, e.g. level=10-20.');
            data.level = max ? [min, max] : min;
        }
        data.name = opts.name ? String(opts.name).slice(0, 40) : what;

        // Quest id: 1 + the map's base index + entity id + the NPC's next quest number.
        const prefix = questIdPrefix(QUEST_STATIC, npc.questMapIndex, npc.id);
        let number = 0;
        for (const id in QuestData.Data) {
            if (id.length === prefix.length + 2 && id.startsWith(prefix))
                number = Math.max(number, parseInt(id.slice(prefix.length), 10));
        }
        number++;
        if (number > MAX_QUESTS_PER_NPC) {
            this.reply('This NPC already has ' + MAX_QUESTS_PER_NPC + ' quests.');
            return;
        }
        const questId = String(makeQuestId(QUEST_STATIC, npc.questMapIndex, npc.id, number));

        // The quest belongs to the NPC through its id (base index + entity
        // id), so nothing on the NPC's entity.json record changes.
        addQuest(questId, data);
        npc.setQuests(QuestData.questsForNpc(npc.questMapIndex, npc.id));
        this.reply(
            'Added quest ' + questId + ' (' + data.name + ') to "' + npc.name + '". Saved to quests.json.'
        );
    }
}
