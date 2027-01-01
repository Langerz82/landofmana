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
import Messages from '../net/message.js';
import { Types, ItemTypes } from '../core/common.js';
import Utils from '../../shared/server/serverutils.js';
import MobData from '../data/mobdata.js';
import ItemData from '../data/itemdata.js';
import ItemLootData from '../data/itemlootdata.js';
import ItemRoom from '../items/itemroom.js';
import QuestData from '../data/questdata.js';
import { G_DEBUG, G_DIALOGUE_DELAY } from '../core/constants.js';
import { isServiceNpc } from '../packets/servicenpc.js';
import QuestText from './questtext.js';
import Tutorial from './tutorial.js';
import Storyline from './storyline.js';
import QuestId, {
    QUEST_DYNAMIC,
    MAX_DYNAMIC_QUESTS_PER_NPC
} from './questid.js';
import { log } from '../core/context.js';

class EntityQuests {
    constructor(entity) {
        this.entity = entity;

        this.quests = {};
    }

    acceptQuest(player, questId) {
        if (!Object.hasOwn(this.quests, questId)) return;

        const quest = this.quests[questId];

        let pQuest = player.quests.getQuestById(parseInt(questId));
        if (pQuest) {
            if (pQuest.status < Types.QuestStatus.COMPLETE) {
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
        // One of the story's big moments, kept until the rest of its chapter
        // is done (storyline.json "locks").
        if (Storyline.isLocked(player, questId)) return;

        pQuest = Object.assign(new Quest(), quest);
        pQuest.data = quest.data;
        // Their own copies: a quest item's chance goes up with every kill.
        for (const key of ['object', 'object2'])
            if (quest[key]) pQuest[key] = { ...quest[key] };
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
        if (!Object.hasOwn(this.quests, questId)) return;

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

    ownsQuest(player, quest) {
        if (Object.hasOwn(this.quests, quest.id)) return true;

        if (!Object.hasOwn(QuestData.Data, quest.id)) {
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
            // A shop, bank, ... makes none up: talking to it opens its window.
            if (isServiceNpc(this.entity)) return false;
            return (
                this.nextDynamicQuestNumber(player) <=
                MAX_DYNAMIC_QUESTS_PER_NPC
            );
        }
        for (const id in this.quests) {
            const cq = player.quests.completeQuests[id];
            const quest = this.quests[id];
            if (cq && quest && !Object.hasOwn(cq, 'reward')) {
                if (QuestData.hasReward(quest)) return true;
            }
        }
        return this.getNextQuestId(player) !== null;
    }

    // Whether `quest` (one of this NPC's, completed by the player) still has
    // gold or items to hand over.
    rewardPending(player, quest) {
        const cq = player.quests.completeQuests[quest.id];
        if (!cq || Object.hasOwn(cq, 'reward')) return false;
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

        if (!Object.hasOwn(pquest, 'reward')) {
            const rewards = quest.reward || [];
            // Nothing to hand over (no gold, no items -- e.g. an XP-only
            // quest, whose XP was already given when it completed): mark it
            // collected without the "Here is your reward" dialogue, and
            // return false so this same talk carries on to the NPC's next
            // quest or its no-more-quests line instead of saying nothing.
            const gold = QuestData.rewardGold(quest, player);
            if (!(gold > 0) && rewards.length === 0) {
                pquest.reward = 1;
                if (quest.repeatable) delete player.quests.completeQuests[quest.id];
                player.quests.claimChapters();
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

            let msg = new Messages.Speech(this.entity, 'QUESTS_REWARD', [
                this.entity.name
            ]);
            player.sendPlayer(msg);

            if (gold > 0) player.items.receiveGold(gold);

            for (const reward of rewards) {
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
            else this.signOffAfterReward(player);
            player.quests.claimChapters();
            player.quests.sendNpcQuestState();
            Tutorial.questStep(player, quest, 'reward');
            return true;
        }
        return false;
    }

    hasQuest(player) {
        for (const quest of player.quests.quests) {
            if (this.ownsQuest(player, quest)) {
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

            if (Object.hasOwn(player.quests.completeQuests, quest.id)) {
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
            if (Storyline.isLocked(player, qid)) continue;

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
        // Its next quest is locked: it says who needs help first.
        const locked = Storyline.lockedSpeech(player, this.quests);
        if (locked) {
            player.sendPlayer(new Messages.Speech(entity, locked.path, locked.vars));
            player.quests.sendNpcQuestState();
            return;
        }
        player.quests.signOffDue = null;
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

    // The NPC's sign-off, if the player finished its last quest away from it
    // and hasn't heard it yet. Returns whether they get to hear it now.
    giveSignOff(player) {
        if (player.quests.signOffDue !== this.entity.npcQuestId) return false;
        this.sendNoQuest(player);
        return true;
    }

    // The reward of an NPC's last quest has just been handed over: once the
    // player has read that, the NPC sends them on to the next one. If they
    // walk off first, they can come back for it (giveSignOff()).
    signOffAfterReward(player) {
        const npc = this.entity;
        if (!Storyline.owesSignOff(player, npc.npcQuestId)) return;
        player.quests.signOffDue = npc.npcQuestId;
        const lines = QuestText.getLineCount(['QUESTS_REWARD']);
        player.quests.setPendingSpeech(npc, G_DIALOGUE_DELAY * lines, () => {
            if (player.isDead || !player.map || player.map !== npc.map) return;
            if (!player.isInScreen([npc.x, npc.y])) return;
            this.giveSignOff(player);
        });
    }

    dynamicQuests(player) {
        if (this.hasQuest(player)) return;
        if (isServiceNpc(this.entity)) return;

        // Each player gets at most MAX_DYNAMIC_QUESTS_PER_NPC made-up quests
        // from one NPC; after that it says its NO_MORE_QUESTS line.
        const number = this.nextDynamicQuestNumber(player);
        if (number > MAX_DYNAMIC_QUESTS_PER_NPC) {
            this.sendNoQuest(player);
            return;
        }
        // No monsters around to make one up from: say so, rather than nothing.
        if (!this.createQuest(player, number)) this.sendNoQuest(player);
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

    getMobObject() {
        let entities = this.entity.map.entities.getMobsAround(this.entity, 35);
        if (entities.length === 0) return;

        const entitycount = Utils.GetGroupCountArray(entities, 'kind');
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

    // Returns whether the player got one.
    createQuest(player, number) {
        const qTypes = [1, 2];
        const questType = qTypes[Utils.randomInt(qTypes.length - 1)];

        return questType === Types.QuestType.GETITEMKIND
            ? this.createQuestItemKind(player, number)
            : this.createQuestKillMobKind(player, number);
    }

    createQuestItemKind(player, number) {
        if (G_DEBUG) console.info('GETITEMKIND');

        const itemKind = Utils.randomInt(ItemLootData.ItemLoot.length - 1);
        const id = this.dynamicQuestId(number);
        let quest = player.quests.getQuestById(id);
        if (!quest) {
            const mobObject = this.getMobObject();
            if (!mobObject) return false;
            mobObject.count = 0;

            const itemCount = Utils.randomRangeInt(1, 5);
            // (a whole number, in percent, and never 0)
            const itemChance = Math.max(1, Math.round((30 * itemCount) / (player.level + 2)));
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
            player.quests.foundQuest(quest);
        } else {
            quest.status = Types.QuestStatus.INPROGRESS;
            player.quests.questAboutItem(quest);
        }
        return true;
    }

    createQuestKillMobKind(player, number) {
        if (G_DEBUG) console.info('KILLMOBKIND');

        const id = this.dynamicQuestId(number);
        let quest = player.quests.getQuestById(id);
        if (!quest) {
            const mobObject = this.getMobObject();
            if (!mobObject) return false;
            const lw = 5;
            const lh = Math.max(player.level - 10, 10);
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
            player.quests.foundQuest(quest);
        } else {
            quest.status = Types.QuestStatus.INPROGRESS;
            player.quests.progressQuest(quest);
        }
        return true;
    }
}

export default EntityQuests;
