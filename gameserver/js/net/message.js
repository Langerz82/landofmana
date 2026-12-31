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

import { Types } from '../core/common.js';
import Utils from '../../shared/server/serverutils.js';
import QuestText from '../quests/questtext.js';
import { G_DIALOGUE_DELAY } from '../core/constants.js';

// What the server tells a player. serialize() gives a message's type and what is in
// it by field, [type, { id: 1, ... }]; whatever sends it then calls pack()
// (shared/js/packets.js) for the plain array that travels.
const Messages = {};
export default Messages;

class Message {}

Messages.Spawn = class extends Message {
    constructor(entity) {
        super();
        this.entity = entity;
    }
    serialize() {
        const { spriteOverride } = this.entity;
        return [Types.Messages.WC_SPAWN, {
            ...this.entity.getState(),
            sprite: spriteOverride ? String(spriteOverride) : undefined
        }];
    }
};

Messages.Despawn = class extends Message {
    constructor(entity) {
        super();
        this.id = entity.id;
        this.mapIndex = entity.map.index;
        this.x = entity.x;
        this.y = entity.y;
    }
    serialize() {
        return [Types.Messages.WC_DESPAWN, { id: this.id, map: this.mapIndex, x: this.x, y: this.y }];
    }
};

// Where the player is on a map they asked for, or were sent to: status 1 to load
// it, 2 they are on it, -1 they stay (packets/movementhandler.js).
Messages.TeleportMap = class extends Message {
    constructor(map, status, x, y, portal) {
        super();
        this.to = { map, status, x, y, portal };
    }
    serialize() {
        return [Types.Messages.WC_TELEPORT_MAP, this.to];
    }
};

Messages.Move = class extends Message {
    constructor(entity, orientation, state, x, y) {
        super();
        ((this.time = Date.now()),
            (this.entity = entity),
            (this.orientation = orientation));
        this.state = state;
        // ?? and not ||: 0 is a valid position.
        this.x = x ?? this.entity.x;
        this.y = y ?? this.entity.y;
    }
    serialize() {
        return [Types.Messages.WC_MOVE, {
            time: this.time,
            map: this.entity.map.index,
            id: this.entity.id,
            orientation: parseInt(this.orientation, 10),
            state: this.state,
            speed: this.entity.moveSpeed,
            x: this.x,
            y: this.y
        }];
    }
};

Messages.MovePath = class extends Message {
    constructor(entity, path) {
        super();
        ((this.time = Date.now()),
            (this.entity = entity),
            (this.path = path),
            (this.orientation = entity.orientation));
    }
    serialize() {
        this.entity.interrupted = this.entity.interrupted ? 1 : 0;
        return [Types.Messages.WC_MOVEPATH, {
            time: this.time,
            map: this.entity.map.index,
            id: this.entity.id,
            orientation: parseInt(this.orientation, 10),
            interrupted: this.entity.interrupted,
            speed: this.entity.moveSpeed,
            path: this.path
        }];
    }
};

// Each bar (Types.Bars): its amount and maximum, and how much it changed.
// changes: { hp: -5 }, none for just the amounts.
Messages.ChangePoints = class extends Message {
    constructor(entity, changes = {}) {
        super();
        this.id = entity.id;
        this.bars = Types.Bars.flatMap((bar) => [
            entity.stats[bar],
            entity.stats[bar + 'Max'],
            changes[bar] || 0
        ]);
    }
    serialize() {
        return [Types.Messages.WC_CHANGEPOINTS, { id: this.id, bars: this.bars }];
    }
};

Messages.Error = class extends Message {
    constructor(message) {
        super();
        this.message = message;
    }
    serialize() {
        return [Types.Messages.WC_ERROR, { text: this.message }];
    }
};

Messages.Notify = class extends Message {
    constructor(group, message, vars) {
        super();
        this.group = group;
        this.message = message;
        this.vars = [].concat(vars || []); // (one alone will do)
    }
    serialize() {
        return [Types.Messages.WC_NOTIFY, { group: this.group, text: this.message, vars: this.vars }];
    }
};

// NPC speech / quest dialogue (WC_SPEECH). The server picks the lang entry;
// the client looks its text up. `source` is a lang key (e.g. 'QUESTS_REWARD') or a lang path (e.g.
// ['QUESTS', '1000100000201', 0] -- see questtext.js); `vars` is positional fill-in
// data ({0},{1}... -- NPC names/directions; quest variables like %name%/
// %count% are generated by the client); `delay` is how long (ms) each line
// is shown before advancing -- only sent when it differs from
// Types.DIALOGUE_DELAY_DEFAULT, so it goes last and is usually omitted.
// For a quest offer the server activates the quest itself when the dialogue
// ends (EntityQuests.offerQuest()); the packet doesn't say which quest -- a
// client that finishes early reports it with CW_QUEST and the server accepts
// whatever offer it has pending for that NPC.
Messages.Speech = class extends Message {
    constructor(entity, source, vars, delay) {
        super();
        this.id = entity.id;
        this.path = Array.isArray(source) ? source : [String(source)];
        this.vars = vars || [];
        this.delay = delay || G_DIALOGUE_DELAY;
    }
    serialize() {
        const delay = this.delay !== Types.DIALOGUE_DELAY_DEFAULT ? this.delay : undefined;
        return [Types.Messages.WC_SPEECH, { id: this.id, path: this.path, vars: this.vars, delay }];
    }
};

// Quest state + text references. The first 13 fields are quest.toClient(); the
// 14th is the object from QuestText.getQuestText(): {desc[, summary][, delay]}
// where desc/summary are lang paths the client looks up (null = none); the
// client fills in their variables from the quest fields. `summary` is only
// included when the quest is STARTED -- it never changes afterwards, so the
// client keeps the one it has.
Messages.Quest = class extends Message {
    constructor(quest) {
        super();
        this.quest = quest;
    }
    serialize() {
        const started = this.quest.status === Types.QuestStatus.STARTED;
        return [Types.Messages.WC_QUEST, [...this.quest.toClient(), QuestText.getQuestText(this.quest, started)]];
    }
};

// view: { rank, count } to send instead of the current progress (taskhandler.js).
Messages.Achievement = class extends Message {
    constructor(achievement, view) {
        super();
        this.achievement = achievement;
        this.view = view || null;
    }
    serialize() {
        return [Types.Messages.WC_ACHIEVEMENT, this.achievement.toClient(this.achievement, this.view)];
    }
};

Messages.SkillLoad = class extends Message {
    constructor(index, exp) {
        super();
        this.index = index;
        this.exp = exp;
    }
    serialize() {
        return [Types.Messages.WC_SKILLLOAD, { skill: this.index, exp: this.exp }];
    }
};

// Active timed skill effects on one entity, sent to everyone who can see it
// whenever one starts or ends (effecthandler/skilleffect.js) and when the
// entity comes into view (map/mapentities.js): none when it has none left. Only
// effects with a duration are listed (one-hit "attack" skills end in the same
// tick they start, so there's nothing to show for them).
Messages.SkillEffects = class extends Message {
    constructor(entity) {
        super();
        this.id = entity.id;
        this.effects = [];
        const now = Date.now();
        for (const se of entity.activeEffects || []) {
            if (!(se.duration > 0)) continue;
            const left = se.startedAt
                ? Math.max(0, se.duration - (now - se.startedAt))
                : se.duration;
            this.effects.push(se.skillId, Math.round(left));
        }
    }
    serialize() {
        return [Types.Messages.WC_SKILLEFFECTS, { id: this.id, effects: this.effects }];
    }
};

// A skill was just cast: clients play its particle burst on each target
// (the caster itself for self skills).
Messages.SkillCast = class extends Message {
    constructor(source, skillId, targets) {
        super();
        this.sourceId = source.id;
        this.skillId = skillId;
        this.targetIds = targets.filter((t) => t).map((t) => t.id);
    }
    serialize() {
        return [Types.Messages.WC_SKILL_CAST, { source: this.sourceId, skill: this.skillId, targets: this.targetIds }];
    }
};

// skillXPs: [skill, exp, skill, exp, ...].
Messages.SkillXP = class extends Message {
    constructor(skillXPs) {
        super();
        this.skillXPs = skillXPs;
    }
    serialize() {
        return [Types.Messages.WC_SKILL_XP, { count: this.skillXPs.length / 2, skills: this.skillXPs }];
    }
};

Messages.Chat = class extends Message {
    constructor(player, group, message) {
        super();
        this.playerId = player.id;
        this.name = player.name;
        this.group = group;
        this.message = message;
    }
    // The name is for a receiver who can't see the sender (another map, or out
    // of view) and so doesn't know the id.
    serialize() {
        return [Types.Messages.WC_CHAT, { id: this.playerId, group: this.group, text: this.message, name: this.name }];
    }
};

// (entity1, entity2, hpMod, hp, maxHp, crit, effects)

Messages.Damage = class extends Message {
    constructor(data) {
        super();
        const attacker = data[0];
        const target = data[1];
        this.entity1 = attacker;
        this.entity2 = target;
        this.hpMod = data[2];
        this.hp = target.stats.hp;
        this.hpMax = target.stats.hpMax;
        this.crit = data[3] ? 1 : 0;
        this.effects = data[4];
        this.isAttack = data[5] ? 1 : 0;
    }
    serialize() {
        return [Types.Messages.WC_DAMAGE, {
            source: this.entity1.id,
            target: this.entity2.id,
            orientation: this.entity1.orientation,
            change: this.hpMod,
            hp: this.hp,
            hpMax: this.hpMax,
            crit: this.crit,
            isAttack: this.isAttack,
            effects: Array.isArray(this.effects) ? this.effects : []
        }];
    }
};

Messages.StatInfo = class extends Message {
    constructor(player) {
        super();
        this.player = player;
    }
    serialize() {
        const { stats } = this.player;
        const bars = Types.Bars.flatMap((bar) => [stats[bar], stats[bar + 'Max']]);
        return [Types.Messages.WC_STATINFO, { ...stats, bars }];
    }
};

Messages.AppearanceList = class extends Message {
    // This is the WC_APPEARANCE packet: which appearance items this player
    // owns, as a 0/1 flag array packed and base64-encoded by
    // Utils.BinArrayToBase64(), like everywhere else `looks` travels.
    constructor(user, looks) {
        super();
        this.looks = Utils.BinArrayToBase64(user.looks);
        this.prices = looks.prices;
    }
    serialize() {
        return [Types.Messages.WC_APPEARANCE, { looks: this.looks, prices: this.prices }];
    }
};

// type 0 - INVENTORY
// type 1 - BANK
// type 2 - EQUIPMENT

Messages.ItemSlot = class extends Message {
    constructor(type, items) {
        super();
        this.type = type;
        this.items = items;
    }
    serialize() {
        return [Types.Messages.WC_ITEMSLOT, {
            store: this.type,
            count: this.items.length,
            items: this.items.flatMap((item) => (item.itemKind === -1 ? [item.slot, -1] : item.toArray()))
        }];
    }
};

Messages.ItemLevelUp = class extends Message {
    constructor(index, item) {
        super();
        this.index = index;
        this.item = item;
    }
    serialize() {
        const { itemNumber: level, itemExperience: exp } = this.item;
        return [Types.Messages.WC_ITEMLEVELUP, { slot: this.index, level, exp }];
    }
};

Messages.Stat = class extends Message {
    constructor(type, value, change) {
        super();
        this.type = type;
        this.value = value;
        this.change = change;
    }
    serialize() {
        return [Types.Messages.WC_STAT, { stat: this.type, value: this.value, change: this.change }];
    }
};

Messages.LevelUp = class extends Message {
    constructor(type, level, exp) {
        super();
        this.type = type;
        this.level = level;
        this.exp = exp;
    }
    serialize() {
        return [Types.Messages.WC_LEVELUP, { type: this.type, level: this.level, exp: this.exp }];
    }
};

// (world/dailytasks.js)
Messages.DailyTasks = class extends Message {
    constructor(secondsLeft, tasks) {
        super();
        this.secondsLeft = secondsLeft;
        this.tasks = tasks;
    }
    serialize() {
        return [Types.Messages.WC_DAILY_TASKS, {
            secondsLeft: this.secondsLeft,
            tasks: this.tasks.map((t) => [t.kind, t.target, t.progress, t.xp, t.gold])
        }];
    }
};

// Where the player stands with the main story (quests/storyline.js
// storyState()): the chapter, the NPC to see, and -- when that NPC is on
// another map -- the exits that lead there, or that only MENU >> TOWN does. Texts are the client's, from
// lang.json (STORY_*), by chapter id and NPC key.
Messages.Story = class extends Message {
    constructor(state) {
        super();
        this.state = state;
    }
    serialize() {
        const s = this.state;
        return [Types.Messages.WC_STORY, {
            kind: 1,
            mode: s.mode,
            chapter: s.chapter,
            chapters: s.chapters,
            chapterId: s.chapterId,
            done: s.done || 0,
            total: s.total || 0,
            npcQuestId: s.npcQuestId || 0,
            npcKey: s.npcKey || '',
            npcName: s.npcName || '',
            level: s.level || 0,
            exits: s.exits || [],
            town: s.town ? 1 : 0
        }];
    }
};

// A chapter of the story finished, and the gold paid for it.
Messages.StoryChapter = class extends Message {
    constructor(chapter) {
        super();
        this.chapter = chapter;
    }
    serialize() {
        const { index, id, gold } = this.chapter;
        return [Types.Messages.WC_STORY, { kind: 2, chapter: index + 1, chapterId: id, gold }];
    }
};

// Rankings (world/leaderboard.js).
Messages.Leaderboard = class extends Message {
    constructor(categories) {
        super();
        this.categories = categories;
    }
    serialize() {
        return [Types.Messages.WC_LEADERBOARD, { categories: this.categories }];
    }
};

// A tab of the auctions: [index, listing], ... (world/auction.js).
Messages.AuctionOpen = class extends Message {
    constructor(tab, listings) {
        super();
        this.tab = tab;
        this.listings = listings;
    }
    serialize() {
        return [Types.Messages.WC_AUCTIONOPEN, {
            tab: this.tab,
            count: this.listings.length,
            listings: this.listings.flatMap(([index, listing]) => [index, ...listing.toArray()])
        }];
    }
};

Messages.Gold = class extends Message {
    constructor(player) {
        super();
        this.invgold = player.items.gold[0];
        this.bankgold = player.items.gold[1];
        this.gems = player.user.gems;
    }
    serialize() {
        return [Types.Messages.WC_GOLD, { gold: this.invgold, bankGold: this.bankgold, gems: this.gems }];
    }
};

// A block picked up (action 0) or put down (1) by `playerId`.
Messages.BlockModify = class extends Message {
    constructor(block, playerId, action) {
        super();
        this.blockId = block.id;
        this.playerId = playerId;
        this.action = action;
    }
    serialize() {
        return [Types.Messages.WC_BLOCK_MODIFY, { id: this.playerId, action: this.action, block: this.blockId }];
    }
};

Messages.PartyInvite = class extends Message {
    constructor(inviter) {
        super();
        this.id = inviter.id;
        this.name = inviter.name;
    }
    // (name: as in Messages.Chat)
    serialize() {
        return [Types.Messages.WC_PARTY, { kind: 2, id: this.id, name: this.name }];
    }
};

Messages.Party = class extends Message {
    constructor(members) {
        super();
        this.members = members;
    }
    serialize() {
        return [Types.Messages.WC_PARTY, { kind: 1, members: this.members }];
    }
};

// The members, leader first; id 0 (and no members) means "not in a guild".
Messages.Guild = class extends Message {
    constructor(id, name, members) {
        super();
        this.id = id;
        this.name = name;
        this.members = members; // flat [name, online(0|1), ...]
    }
    serialize() {
        return [Types.Messages.WC_GUILD, { kind: 1, id: this.id, name: this.name, members: this.members }];
    }
};

// Answered with CW_GUILD 3.
Messages.GuildInvite = class extends Message {
    constructor(id, name, inviter) {
        super();
        this.id = id;
        this.name = name;
        this.inviter = inviter;
    }
    serialize() {
        return [Types.Messages.WC_GUILD, { kind: 2, id: this.id, name: this.name, inviter: this.inviter }];
    }
};

// Guild chat. Sent by name, not entity id, since guildmates are usually not in view.
Messages.GuildChat = class extends Message {
    constructor(sender, text) {
        super();
        this.sender = sender;
        this.text = text;
    }
    serialize() {
        return [Types.Messages.WC_GUILD, { kind: 3, sender: this.sender, text: this.text }];
    }
};

Messages.PlayerInfo = class extends Message {
    constructor(player) {
        super();
        this.player = player;
    }
    serialize() {
        return [Types.Messages.WC_PLAYERINFO, this.player.stats.exp];
    }
};

Messages.setSprite = class extends Message {
    constructor(entity, sprite1, sprite2) {
        super();
        this.id = entity.id;
        this.sprite1 = sprite1;
        this.sprite2 = sprite2;
    }
    serialize() {
        return [Types.Messages.WC_SET_SPRITE, { id: this.id, sprite0: this.sprite1, sprite1: this.sprite2 }];
    }
};

Messages.Harvest = class extends Message {
    constructor(player, action, gx, gy, duration) {
        super();
        this.duration = duration || 0;
        this.id = player.id;
        this.action = action;
        this.gx = gx;
        this.gy = gy;
    }
    serialize() {
        return [Types.Messages.WC_HARVEST, {
            id: this.id,
            action: this.action,
            x: this.gx,
            y: this.gy,
            duration: this.duration > 0 ? this.duration : undefined
        }];
    }
};
