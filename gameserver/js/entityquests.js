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

import Quest, { getQuestObject } from './quest.js';
import Messages from './message.js';
import { Types, ItemTypes } from './common.js';
import Utils from './utils.js';
import MobData from './data/mobdata.js';
import ItemData from './data/itemdata.js';
import ItemLootData from './data/itemlootdata.js';
import ItemRoom from './items/itemroom.js';
import QuestData from './data/questdata.js';
import { G_DEBUG, G_DIALOGUE_DELAY } from './constants.js';
import QuestText from './questtext.js';
import Tutorial from './tutorial.js';
import QuestId, {
    QUEST_DYNAMIC,
    MAX_DYNAMIC_QUESTS_PER_NPC
} from './questid.js';
import { log } from './context.js';

// FIX: MobData, ItemData, ItemLootData, and ItemRoom were all used throughout
// this file (getMobObject, createQuestItemKind, giveReward) but never
// imported -- a leftover from the CommonJS version where these really were
// implicit globals. Uncaught
// ReferenceErrors here broke dynamic quest generation and reward-giving
// entirely. Utils was also referenced (getMobObject/createQuestItemKind) but
// commented out above; uncommented and switched to a real import.

class EntityQuests {
    constructor(entity) {
        this.entity = entity;

        this.quests = {};
    }

    acceptQuest(player, questId) {
        if (!this.quests.hasOwnProperty(questId)) return;

        const quest = this.quests[questId];

        let pQuest = player.quests.getQuestById(parseInt(questId));
        if (pQuest) {
            if (pQuest.status < Types.QuestStatus.COMPLETE) {
                // FIX: this player's copy of the quest can predate the
                // npcQuestId format change (or simply be stale) and still be
                // carrying QuestData's shared, kind-based npcQuestId (see the
                // FIX below on the fresh-accept path for why that breaks
                // client-side quest speech). Re-stamping it here too means a
                // simple re-sync (re-talking to the NPC while the quest is
                // already in progress) self-heals it, not just a brand new
                // accept.
                pQuest.npcQuestId = this.entity.npcQuestId;
                pQuest.status = Types.QuestStatus.INPROGRESS;
                player.quests.progressQuest(pQuest);
                return;
            }
        }

        // One quest at a time per NPC: never start another while one of this
        // NPC's quests is still under way or its reward hasn't been handed
        // over (e.g. an offer dialogue that ends after something changed).
        if (this.isBusyFor(player)) return;
        // A new quest needs the player's level inside its minLevel / maxLevel
        // (getNextQuestId() only offers those; this also covers a client
        // asking for one directly).
        if (!QuestData.canTake(quest, player)) return;

        pQuest = Object.assign(new Quest(), quest);
        pQuest.data = quest.data;
        // FIX: `quest` here is QuestData.Data[questId] -- one shared object
        // reused by every NPC instance and every player that's ever offered
        // this authored quest. (Its npcQuestId used to be `data.npcKind`, an
        // NPC *kind*; it's now the owning NPC's own npcQuestId, from the
        // quest id's map index + entity id -- questid.js, questdata.js -- so
        // it already matches; stamping it below keeps that true.) That's fine
        // server-side (EntityQuests.ownsQuest() never consults npcQuestId
        // for authored quests -- it checks `this.quests` membership
        // instead), but this same npcQuestId also rides along to the client
        // on every Quest message (quest.toClient(), message.js's
        // Messages.Quest), and the client uses exactly that field to find
        // which on-screen NPC a quest's dialogue/bubble belongs to
        // (client/js/game/gameentityqueries.js's getNpcByQuestKind(), called
        // from clientcallbacksquest.js's onQuest()/questSpeech() --
        // `entity.npcQuestId === quest.npcQuestId`). Since NPC instances now
        // report a globally-unique per-instance npcQuestId of their own (see
        // entity/npcstatic.js / entity/npcmove.js), leaving this at the
        // shared kind value means it can never match the accepting NPC's own
        // npcQuestId again -- getNpcByQuestKind() always returns null, and
        // quest-accept/progress/complete speech silently stops appearing for
        // every authored quest. Stamping the accepting NPC's own npcQuestId
        // onto this player's copy (not the shared QuestData template) is
        // what makes the two line back up.
        pQuest.npcQuestId = this.entity.npcQuestId;
        player.quests.foundQuest(pQuest);
    }

    // Plays an authored quest's offer dialogue (lang QUESTS[id][0] -- sent as
    // a lang path, the client looks the text up) and activates the quest on
    // the server once that dialogue has finished -- the server owns the
    // timing. The packet carries no quest id; a client that finishes the
    // dialogue early reports it with CW_QUEST (see
    // WorldActionHandler.handleQuest()) and the pending offer is accepted
    // then instead.
    offerQuest(player, questId) {
        if (!this.quests.hasOwnProperty(questId)) return;

        const path = QuestText.getQuestOfferPath(questId);
        const lineCount = path ? QuestText.getLineCount(path) : 0;
        const delay = G_DIALOGUE_DELAY;

        if (path) {
            player.sendPlayer(
                new Messages.Speech(this.entity, path, [], delay)
            );
        }

        player.quests.setPendingOffer(
            this.entity,
            questId,
            delay * lineCount,
            () => this.activateOfferedQuest(player, questId)
        );
    }

    // End of the offer dialogue: activate the quest if the player is still
    // around (same proximity rule CW_QUEST accepts always used). acceptQuest()
    // -> PlayerQuests.foundQuest() pushes the new quest to the client.
    activateOfferedQuest(player, questId) {
        const npc = this.entity;
        if (player.isDead || !player.map || !npc.map) return;
        if (player.map !== npc.map) return;
        if (!player.isInScreen([npc.x, npc.y])) return;
        this.acceptQuest(player, questId);
    }

    // FIX: matching used to be "this.entity.npcQuestId === quest.npcQuestId",
    // i.e. purely by NPC *kind*. Since npcQuestId is just entity.kind, any
    // NPC sharing that kind -- not only the one map spawn entry that was
    // actually given this quest via setQuests() -- would satisfy the check,
    // letting the player progress/complete/collect a reward for a quest
    // from the wrong NPC instance. Authored quests (present in QuestData,
    // the shared/data/quests.json set) are now owned exclusively by the NPC
    // instance(s) whose spawn entry listed this exact quest id (tracked in
    // this.quests via setQuests()). Procedurally generated quests
    // (createQuestItemKind/createQuestKillMobKind) are never registered in
    // this.quests and have no single owning spawn entry, so they keep the
    // kind-based fallback -- that ambiguity is intentional for them. That
    // fallback also now requires the player to still be on this NPC's map:
    // kind alone doesn't rule out a same-kind NPC on a different map, and
    // player.map can briefly disagree with the map an entity actually lives
    // on during teleport/map-transition (see the door.tmap/mapId handling
    // in map.js and movementhandler.js), so this guards that window too.
    ownsQuest(player, quest) {
        if (this.quests.hasOwnProperty(quest.id)) return true;

        if (!QuestData.Data.hasOwnProperty(quest.id)) {
            return (
                this.entity.npcQuestId === quest.npcQuestId &&
                this.entity.map.id === player.map.id
            );
        }

        return false;
    }

    // Whether this NPC still has anything quest-wise for the player: a quest
    // of its in progress, a reward still to hand over, or a quest to offer
    // (authored, or one of its MAX_DYNAMIC_QUESTS_PER_NPC made-up ones).
    // Mirrors what talking to it would do (NpcStatic/NpcMove.talk()). The
    // client stops pointing guide arrows at NPCs without
    // (PlayerQuests.sendNpcQuestState()).
    hasQuestsFor(player) {
        for (const q of player.quests.quests) {
            if (this.ownsQuest(player, q)) return true;
        }
        if (Object.keys(this.quests).length === 0) {
            return (
                this.nextDynamicQuestNumber(player) <=
                MAX_DYNAMIC_QUESTS_PER_NPC
            );
        }
        for (const id in this.quests) {
            const cq = player.quests.completeQuests[id];
            const quest = this.quests[id];
            if (cq && quest && !cq.hasOwnProperty('reward')) {
                if (QuestData.hasReward(quest)) return true;
            }
        }
        return this.getNextQuestId(player) !== null;
    }

    // Whether `quest` (one of this NPC's, completed by the player) still has
    // gold or items to hand over.
    rewardPending(player, quest) {
        const cq = player.quests.completeQuests[quest.id];
        if (!cq || cq.hasOwnProperty('reward')) return false;
        return QuestData.hasReward(quest);
    }

    // Whether this NPC is still dealing with a quest of the player's: one in
    // progress, or one completed whose reward hasn't been handed over yet.
    // While so, it offers no other quest -- at most one at a time per NPC.
    isBusyFor(player) {
        for (const q of player.quests.quests) {
            if (q.status !== Types.QuestStatus.COMPLETE && this.ownsQuest(player, q))
                return true;
        }
        for (const id in this.quests) {
            if (this.quests[id] && this.rewardPending(player, this.quests[id]))
                return true;
        }
        return false;
    }

    giveReward(player, quest) {
        const pquest = player.quests.completeQuests[quest.id];
        if (!pquest) return false;

        if (!pquest.hasOwnProperty('reward')) {
            const rewards = quest.reward || [];
            // Nothing to hand over (no gold, no items -- e.g. an XP-only
            // quest, whose XP was already given when it completed): mark it
            // collected without the "Here is your reward" dialogue, and
            // return false so this same talk carries on to the NPC's next
            // quest or its no-more-quests line instead of saying nothing.
            const gold = QuestData.rewardGold(quest, player);
            if (!(gold > 0) && rewards.length === 0) {
                pquest.reward = 1;
                player.quests.sendNpcQuestState();
                Tutorial.questStep(player, quest, 'reward');
                return false;
            }
            const count = player.items.inventory.hasRoomCount();
            if (rewards.length > 0 && count < rewards.length) {
                player.sendPlayer(
                    new Messages.Notify('INVENTORY', 'INVENTORY_FULL')
                );
                return false;
            }

            // NOTE: `msg` is reused/reassigned inside the reward loop below
            // (each rewarded item sends its own "ITEM_ADDED" notify through
            // the same binding), so it stays `let`; the loop's own
            // `var msg = ...` is now a plain reassignment instead of a second
            // declaration.
            let msg = new Messages.Speech(this.entity, 'QUESTS_REWARD', [
                this.entity.name
            ]);
            player.sendPlayer(msg);

            if (gold > 0) player.items.modifyGold(gold);

            for (const reward of rewards) {
                // FIX: `parseInt(reward.itemDurability, 10) || 0` sends `0`
                // whenever the field is simply absent (parseInt(undefined) is
                // NaN, and `NaN || 0` is `0`) -- and every reward entry actually
                // defined right now (shared/data/quests.json's one reward,
                // {"itemKind": 100}, a "Leather Chest 1" armor piece) omits
                // itemDurability entirely. items/baseitem.js's set() treats `0`
                // as a real, explicit value (`arr[2] != null` is true for 0, so
                // it uses `Number(0)` instead of falling back to its own
                // 900-durability default for equipment) -- so `|| 0` here handed
                // out that reward as a broken, 0-durability item every time,
                // instead of a fresh one. `|| null` has the same "field missing
                // vs. explicit 0" collapsing problem in the other direction (an
                // intentionally-0-durability reward would get silently repaired
                // to full instead) -- checking for NaN specifically distinguishes
                // "not a number" (field absent -> let baseitem.js apply its
                // default) from "the number zero" (field present and really is
                // 0 -> keep it 0).
                const durability = parseInt(reward.itemDurability, 10);
                const durabilityMax = parseInt(reward.itemDurabilityMax, 10);
                const item = new ItemRoom([
                    parseInt(reward.itemKind, 10),
                    parseInt(reward.itemNumber, 10) || 1,
                    Number.isNaN(durability) ? null : durability,
                    Number.isNaN(durabilityMax) ? null : durabilityMax,
                    parseInt(reward.itemExperience, 10) || 0
                ]);

                if (ItemTypes.isEquipment(item.itemKind)) {
                    if (!item.itemDurability) item.itemDurability = 900;
                    if (!item.itemDurabilityMax) item.itemDurabilityMax = 900;
                }

                player.items.inventory.putItem(item);
                msg = new Messages.Notify('CHAT', 'ITEM_ADDED', [
                    ItemData.Kinds[item.itemKind].name
                ]);
                player.sendPlayer(msg);
            }
            pquest.reward = 1;
            // Repeatable quest: forget it was done, so the NPC offers it
            // again next time (getNextQuestId()).
            if (quest.repeatable) delete player.quests.completeQuests[quest.id];
            player.quests.sendNpcQuestState();
            Tutorial.questStep(player, quest, 'reward');
            return true;
        }
        return false;
    }

    hasQuest(player) {
        for (const quest of player.quests.quests) {
            if (this.ownsQuest(player, quest)) {
                // FIX: this is the actual "already in progress, re-talk to
                // the NPC" path -- separate from acceptQuest()'s first-accept
                // path (see the FIX comment there for the full npcQuestId/
                // client "quest speech" story). A quest can reach this loop
                // still carrying a stale npcQuestId that predates that fix
                // entirely: one accepted under the old code and never
                // re-synced since, or one reloaded straight from a Redis
                // save written before this fix existed (handleLoadPlayerQuests
                // reconstructs the Quest verbatim from whatever was
                // persisted, npcQuestId included). ownsQuest() having just
                // confirmed this NPC instance really does own the quest
                // means this.entity.npcQuestId is the authoritative value
                // regardless of what's currently stored on it, so stamp it
                // here too -- every re-sync self-heals a stale value instead
                // of only fixing it going forward from a fresh accept.
                const stale = quest.npcQuestId !== this.entity.npcQuestId;
                quest.npcQuestId = this.entity.npcQuestId;
                // Already in progress and nothing to correct: the quest
                // itself hasn't changed, so just have the NPC say its
                // in-progress text (WC_SPEECH). The client fills the
                // variables from its own copy of the quest, found by this
                // NPC's npcQuestId. A STARTED quest becomes INPROGRESS here
                // (a real state change) and a stale npcQuestId has to reach
                // the client, so those still get the full WC_QUEST update.
                const path = QuestText.getQuestDescPath(quest);
                if (
                    quest.status === Types.QuestStatus.INPROGRESS &&
                    !stale &&
                    path
                ) {
                    player.sendPlayer(
                        new Messages.Speech(this.entity, path, [])
                    );
                    return true;
                }
                player.quests.progressQuest(quest);
                return true;
            }
        }

        for (const id in this.quests) {
            const quest = this.quests[id];

            // FIX: was player.quests.hasNpcCompleteQuest(quest.npcQuestId),
            // a kind-based check -- any completed quest from any same-kind
            // NPC would satisfy it, handing out this NPC's reward for a
            // different NPC's completed quest. giveReward() itself already
            // keys strictly off quest.id, so the gate here should too.
            if (player.quests.completeQuests.hasOwnProperty(quest.id)) {
                // A reward still to hand over: the NPC waits for it. If it
                // can't be given (inventory full -- giveReward() says so),
                // stop here rather than move on to offering the next quest.
                if (this.rewardPending(player, quest)) {
                    this.giveReward(player, quest);
                    return true;
                }
                // Nothing to hand over (XP-only): giveReward() just marks it
                // collected and returns false, so the talk carries on.
                if (this.giveReward(player, quest)) {
                    return true;
                }
            }
        }
        return false;
    }

    getNextQuestId(player) {
        for (const qid in this.quests) {
            if (player.quests.completeQuests[qid]) continue;
            // Outside the quest's minLevel / maxLevel: not offered.
            if (!QuestData.canTake(this.quests[qid], player)) continue;

            const pq = player.quests.getQuestById(qid);
            if (pq) continue;
            return qid;
        }
        return null;
    }

    // "No more quests" dialogue. Each NPC can have its own, fully written
    // in lang.json -- NO_MORE_QUESTS[<map's base index>][<entity id>] (e.g. map1's
    // "head EAST and look for Baelan" chain) -- so a translation only has to
    // change lang.json; no direction or name words come from the server.
    // An NPC without one gets NO_MORE_QUESTS_DEFAULT. The entity id is the
    // fixed "id" of the NPC's record in data/maps/<map>/entity.json
    // (map/mapentitystore.js), so it never changes.
    sendNoQuest(player) {
        const entity = this.entity;
        const own = [
            'NO_MORE_QUESTS',
            String(entity.questMapIndex),
            String(entity.id)
        ];
        const path =
            QuestText.getLineCount(own) > 0 ? own : ['NO_MORE_QUESTS_DEFAULT'];
        player.sendPlayer(new Messages.Speech(entity, path, []));
        player.quests.sendNpcQuestState();
    }

    dynamicQuests(player) {
        if (this.hasQuest(player)) return;

        // Each player gets at most MAX_DYNAMIC_QUESTS_PER_NPC made-up quests
        // from one NPC; after that it says its NO_MORE_QUESTS line.
        const number = this.nextDynamicQuestNumber(player);
        if (number > MAX_DYNAMIC_QUESTS_PER_NPC) {
            this.sendNoQuest(player);
            return;
        }
        this.createQuest(player, number);
    }

    // Dynamic quest ids from this NPC are 2<map><entity id><01-99>
    // (questid.js). The next number is one more than the dynamic quests this
    // player has already had from it, done or in progress.
    nextDynamicQuestNumber(player) {
        const prefix = QuestId.questIdPrefix(
            QUEST_DYNAMIC,
            this.entity.questMapIndex,
            this.entity.id
        );
        const fromThisNpc = (id) =>
            String(id).length === prefix.length + 2 &&
            String(id).startsWith(prefix);
        let count = 0;
        for (const id in player.quests.completeQuests) {
            if (fromThisNpc(id)) count++;
        }
        for (const q of player.quests.quests) {
            if (fromThisNpc(q.id)) count++;
        }
        return count + 1;
    }

    dynamicQuestId(number) {
        return QuestId.makeQuestId(
            QUEST_DYNAMIC,
            this.entity.questMapIndex,
            this.entity.id,
            number
        );
    }

    // FIX: `self` was referenced here without ever being declared/assigned
    // in this method -- a ReferenceError on every call. `this.entity` (used
    // consistently elsewhere in this class) is what was meant.
    getMobObject() {
        let entities = this.entity.map.entities.getMobsAround(this.entity, 35);
        if (entities.length === 0) return;

        const entitycount = Utils.GetGroupCountArray(entities, 'kind');
        // PERF: this ran on every NPC dynamic-quest lookup and unconditionally
        // JSON.stringify'd + logged the same array 3 times (once before the
        // length check, again before sort, again after -- the pre-sort log
        // was pure duplication). Gated behind G_DEBUG like the rest of this
        // codebase's per-request logging, and dropped the redundant middle
        // call.
        if (G_DEBUG)
            console.warn('entitycount=' + JSON.stringify(entitycount));
        if (entitycount.length === 0) return null;
        entitycount.sort(function (a, b) {
            return b[1] - a[1];
        });
        if (G_DEBUG) log.info('entitycount=' + JSON.stringify(entitycount));
        const kind = parseInt(entitycount[0][0], 10);

        entities = entities.filter(function (entity) {
            return entity.kind === kind;
        });
        const minLevel = Utils.minProp(entities, 'level').level;

        const mobCount = parseInt(entitycount[0][1], 10);
        if (mobCount <= 0) return null;
        if (!MobData.Kinds[kind]) return null;

        return getQuestObject([
            Types.EntityTypes.MOB,
            kind,
            mobCount,
            0,
            minLevel,
            100
        ]);
    }

    createQuest(player, number) {
        const qTypes = [1, 2];
        //var qTypes = [2];
        const questType = qTypes[Utils.randomInt(qTypes.length - 1)];

        const pLvl = player.level;

        // NOTE: was flagged "TODO - FIX UP QUESTS FOR NEW STRUCTURE." Traced
        // the dispatch below against Quest's constructor (quest.js) and the
        // per-instance npcQuestId scheme (npcQuestId assigned in
        // npcmove.js/npcstatic.js's constructors, consumed throughout this
        // file's acceptQuest/ownsQuest/hasQuest/giveReward) -- qTypes = [1,
        // 2] lines up with Types.QuestType.KILLMOBKIND/GETITEMKIND exactly,
        // and both createQuestItemKind()/createQuestKillMobKind() below
        // build a Quest with the field order Quest's constructor expects.
        // Nothing here is structurally broken against the current
        // (per-instance-npcQuestId) quest data shape. Left as a comment
        // rather than deleted, since "new structure" may refer to a design
        // change beyond what's visible in this file alone (e.g. authored
        // vs. procedural quest unification) that a stale trace like this
        // one can't rule out -- flagging for whoever has that fuller
        // context rather than asserting it's resolved.
        if (questType === Types.QuestType.GETITEMKIND) {
            this.createQuestItemKind(player, number);
        }
        if (questType === Types.QuestType.KILLMOBKIND) {
            this.createQuestKillMobKind(player, number);
        }
    }

    createQuestItemKind(player, number) {
        if (G_DEBUG) console.info('GETITEMKIND');

        const itemKind = Utils.randomInt(ItemLootData.ItemLoot.length - 1);
        const id = this.dynamicQuestId(number);
        let quest = player.quests.getQuestById(id);
        if (!quest) {
            const mobObject = this.getMobObject();
            if (!mobObject) return;
            mobObject.count = 0;

            const itemCount = Utils.randomRangeInt(1, 5);
            const itemChance = (30 * itemCount) / (player.level + 2);
            const itemObject = getQuestObject([
                Types.EntityTypes.ITEMLOOT,
                itemKind,
                itemCount,
                itemChance
            ]);

            quest = new Quest([
                id,
                Types.QuestType.GETITEMKIND,
                this.entity.npcQuestId,
                0,
                0,
                0,
                0,
                mobObject,
                itemObject
            ]);
            //quest.entityId = this.entity.id;
            player.quests.foundQuest(quest);
        } else {
            quest.status = Types.QuestStatus.INPROGRESS;
            player.quests.questAboutItem(quest);
        }
    }

    createQuestKillMobKind(player, number) {
        if (G_DEBUG) console.info('KILLMOBKIND');

        const id = this.dynamicQuestId(number);
        let quest = player.quests.getQuestById(id);
        if (!quest) {
            const mobObject = this.getMobObject();
            if (!mobObject) return;
            const lw = 5;
            const lh = Math.max(player.level - 10, 10);
            //log.info("KILLMOBKIND - lh="+lh);
            mobObject.count = Utils.clamp(lw, lh, mobObject.count / 2);
            mobObject.count = Math.ceil(mobObject.count / 5) * 5;

            quest = new Quest([
                id,
                Types.QuestType.KILLMOBKIND,
                this.entity.npcQuestId,
                0,
                0,
                0,
                0,
                mobObject
            ]);
            //quest.entityId = this.entity.id;
            player.quests.foundQuest(quest);
        } else {
            quest.status = Types.QuestStatus.INPROGRESS;
            player.quests.progressQuest(quest);
        }
    }
}

export default EntityQuests;
