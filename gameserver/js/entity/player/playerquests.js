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

import Messages from '../../net/message.js';
import { Types } from '../../core/common.js';
import Utils from '../../../shared/server/serverutils.js';
import { G_DEBUG } from '../../core/constants.js';
import { Data as QuestData, hasReward } from '../../data/questdata.js';
import Tutorial from '../../quests/tutorial.js';
import Storyline from '../../quests/storyline.js';

class PlayerQuests {
    constructor(player) {
        this.player = player;
        this.quests = [];
        this.completeQuests = {};
        // Quest offer dialogue currently playing for this player, waiting to
        // activate the quest when the dialogue ends: {npcId, questId, timer}.
        this.pendingOffer = null;
        // npcQuestId of the story NPC the player has finished with but whose
        // sign-off (who to see next) they haven't heard yet. Not saved: after
        // logging in again the story arrow and quest log say the same.
        this.signOffDue = null;
    }

    // Schedules `activate` to run once the offer dialogue (delayMs long) has
    // finished on the client. Only one offer can be pending at a time -- a
    // new offer (e.g. re-talking to the NPC) replaces the previous one.
    setPendingOffer(npc, questId, delayMs, activate) {
        this.clearPendingOffer();
        const offer = { npcId: npc.id, questId: String(questId), timer: null };
        offer.timer = setTimeout(() => {
            if (this.pendingOffer !== offer) return;
            this.pendingOffer = null;
            activate();
        }, Math.max(0, delayMs));
        this.pendingOffer = offer;
    }

    // The same for something else an NPC says after its current dialogue: `say`
    // runs when that ends (delayMs, or earlier if the player skips through it
    // -- runPendingSpeech()). Takes the place of any pending offer.
    setPendingSpeech(npc, delayMs, say) {
        this.setPendingOffer(npc, '', delayMs, say);
        this.pendingOffer.say = say;
    }

    // Whether this NPC had something more to say, which it now has.
    runPendingSpeech(npcId) {
        const offer = this.pendingOffer;
        if (!offer || offer.npcId !== npcId || !offer.say) return false;
        this.clearPendingOffer();
        offer.say();
        return true;
    }

    // The quest id of the offer pending for this NPC, or null.
    getPendingOfferQuestId(npcId) {
        const offer = this.pendingOffer;
        return offer && offer.npcId === npcId ? offer.questId : null;
    }

    clearPendingOffer() {
        if (!this.pendingOffer) return;
        clearTimeout(this.pendingOffer.timer);
        this.pendingOffer = null;
    }

    questAboutKill(mob, quest) {
        const [minLevel, maxLevel] = quest.object.level;
        if (
            quest.type === Types.QuestType.KILLMOBKIND &&
            quest.count < quest.object.count &&
            mob.kind === quest.object.kind &&
            mob.level >= minLevel &&
            mob.level <= maxLevel
        ) {
            if (G_DEBUG) console.info('_questAboutKill - conditions met.');
            quest.data1 += ~~(mob.stats.xp / 1.5);
            if (++quest.count === quest.object.count) {
                this.completeQuest(quest, quest.data1);
            } else {
                this.progressQuest(quest);
            }
        }
    }

    questAboutItemCheck(target, quest) {
        const p = this.player;

        const lootKind = quest.object2.kind + 1000;
        if (
            quest.object2.type === Types.EntityTypes.ITEMLOOT &&
            quest.object.type === Types.EntityTypes.MOB &&
            quest.object.kind === target.kind &&
            quest.status !== Types.QuestStatus.COMPLETE &&
            (quest.count < quest.object2.count ||
                p.items.inventory.hasItemCount(lootKind) < quest.object2.count)
        ) {
            target.questDrops[lootKind] = parseInt(quest.object2.chance * 10);
            if (quest.object2.chance < 1000) quest.object2.chance += 1;
        }
    }

    questAboutUseNode(quest) {
        const p = this.player;

        quest.count++;
        if (quest.count >= quest.object.count) {
            quest.count = quest.object.count;
            const xp = quest.object.count * 10 * p.level;
            this.completeQuest(quest, xp);
        } else {
            this.progressQuest(quest);
        }
    }

    questAboutItem(quest) {
        const p = this.player;

        if (G_DEBUG) console.info(JSON.stringify(quest));
        const kind = quest.object2.kind + 1000;
        const countItems = p.items.inventory.hasItemCount(kind);
        quest.count = countItems;
        this.progressQuest(quest);
        // Tutorial tips (tutorial.js): all the items are in -- once per
        // quest, not again on every later pickup.
        if (quest.count >= quest.object2.count && !quest.tutorialReady) {
            quest.tutorialReady = true;
            Tutorial.questStep(p, quest, 'ready');
        }
    }

    questAboutItemComplete(quest, callback) {
        const p = this.player;
        if (
            quest.count >= quest.object2.count &&
            quest.status === Types.QuestStatus.INPROGRESS
        ) {
            const kind = quest.object2.kind + 1000;
            if (!p.items.inventory.hasItems(kind, quest.object2.count)) return;

            p.items.inventory.removeItemKind(kind, quest.object2.count);
            const xp = quest.object2.count * 20 * p.level;
            this.completeQuest(quest, xp);
            if (callback) callback(quest);
            return true;
        }
        return false;
    }

    // The player went up a level (Types.EventType.LEVELUP, dispatched by
    // world/taskhandler.js processEvent()): completes gain-a-level quest
    // `quest` (Types.QuestType.LEVELUP). No quest XP -- it would just be
    // more levelling.
    questAboutLevelUp(quest) {
        if (quest.status === Types.QuestStatus.COMPLETE) return;
        quest.count = quest.object ? quest.object.count : 1;
        this.completeQuest(quest, 0);
    }

    sendQuest(quest) {
        const p = this.player;
        p.sendPlayer(new Messages.Quest(quest));
        this.sendNpcQuestState();
    }

    // Tells the client which NPCs on the player's map have nothing more
    // quest-wise for this player (WC_NOTIFY group "NPC_NO_QUESTS", followed
    // by their npcQuestIds -- EntityQuests.hasQuestsFor()), so it stops
    // pointing guide arrows at them. Sent at login, on entering a map
    // (`force`) and whenever the player's quests change -- only when the
    // list actually changed. Straight down the connection, like
    // Player.sendAdminMode(): at login the player isn't on a map's
    // broadcaster yet.
    sendNpcQuestState(force) {
        const p = this.player;
        if (!p.map || !p.map.entities || !p.packetHandler) return;
        const ids = [];
        const check = (npc) => {
            if (npc && npc.entityQuests && !npc.entityQuests.hasQuestsFor(p))
                ids.push(npc.npcQuestId);
        };
        p.map.entities.npcs.forEach(check);
        p.map.entities.npcplayers.forEach(check);
        this.sendStory(force);
        const key = p.map.id + ':' + ids.join(',');
        if (!force && key === this._npcQuestStateKey) return;
        this._npcQuestStateKey = key;
        p.packetHandler.send(
            new Messages.Notify('NPC_NO_QUESTS', '', ids).serialize()
        );
    }

    // Tells the client where the player stands with the main story
    // (quests/storyline.js): the chapter, and the NPC to see next and how to get
    // there. Sent along with sendNpcQuestState(), and on a level-up; only when
    // it changed (or `force`).
    sendStory(force) {
        const p = this.player;
        if (!p.map || !p.map.entities || !p.packetHandler) return;
        const state = Storyline.storyState(p);
        if (!state) return;
        const msg = new Messages.Story(state).serialize();
        const key = p.map.id + ':' + JSON.stringify(msg);
        if (!force && key === this._storyKey) return;
        this._storyKey = key;
        p.packetHandler.send(msg);
    }

    // Pays for the story chapters the player has finished, once each.
    claimChapters() {
        const p = this.player;
        for (const chapter of Storyline.claimChapters(p)) {
            p.items.receiveGold(chapter.gold);
            // straight down the connection like sendStory(), so it comes first
            if (p.packetHandler) p.packetHandler.send(new Messages.StoryChapter(chapter).serialize());
        }
    }

    // Tells the client, at login, which NPCs still hold a reward (gold or
    // items) for a quest this player completed but hasn't collected
    // (WC_NOTIFY group "QUEST_REWARDS_PENDING", followed by their
    // npcQuestIds), so it guides the player back to them -- completed quests
    // aren't in the login quest list, so the client can't tell on its own.
    // Rewards only exist on authored quests (QuestData).
    sendPendingRewards() {
        const p = this.player;
        if (!p.packetHandler) return;
        const ids = [];
        for (const id in this.completeQuests) {
            const cq = this.completeQuests[id];
            if (!cq || Object.hasOwn(cq, 'reward')) continue;
            const def = QuestData[id];
            if (!hasReward(def)) continue;
            const npcQuestId = def.npcQuestId >= 0 ? def.npcQuestId : cq.npcid;
            if (npcQuestId != null && !ids.includes(npcQuestId))
                ids.push(npcQuestId);
        }
        if (ids.length === 0) return;
        p.packetHandler.send(
            new Messages.Notify('QUEST_REWARDS_PENDING', '', ids).serialize()
        );
    }

    progressQuest(quest) {
        quest.status = Types.QuestStatus.INPROGRESS;
        this.sendQuest(quest);
    }

    completeQuest(quest, xp) {
        if (xp > 0) {
            const multiplier = quest.data ? quest.data.expMultiplier : 1;
            this.player.progression.incExp(xp * multiplier);
        }

        quest.status = Types.QuestStatus.COMPLETE;
        // The NPC's last quest, handed in to it: it goes straight on to say who
        // to see next. Completed out in the field, the player goes back for that.
        quest.signOff = Storyline.signOffAfter(this.player, quest);
        this.sendQuest(quest);
        this.completeQuests[quest.id] = { npcid: quest.npcQuestId };
        this.removeQuest(quest);
        if (!quest.signOff && Storyline.owesSignOff(this.player, quest.npcQuestId))
            this.signOffDue = quest.npcQuestId;
        this.claimChapters();
        this.sendNpcQuestState();
        // Tutorial tips (tutorial.js): objective done, go back to the NPC.
        // Item quests complete when they're handed in at the NPC, so their
        // "ready" tips went out when the last item was picked up instead.
        if (quest.type !== Types.QuestType.GETITEMKIND)
            Tutorial.questStep(this.player, quest, 'ready');
    }

    removeQuest(quest) {
        Utils.removeFromArray(this.quests, quest);
        //delete quest;
        quest = null;
    }

    foundQuest(quest) {
        this.quests.push(quest);
        quest.status = Types.QuestStatus.STARTED;
        this.sendQuest(quest);
        Tutorial.questStep(this.player, quest, 'start');
    }

    hasNpcCompleteQuest(npcQuestId) {
        const cq = this.completeQuests;
        for (const qid in cq) {
            const q = cq[qid];
            if (Object.hasOwn(q, 'npcid') && q.npcid === npcQuestId)
                return true;
        }
        return false;
    }

    getQuestById(id) {
        return this.quests.find(function (q) {
            return q.id === id;
        });
    }

    hasQuest(id) {
        return this.getQuestById(id) != null;
    }

    // Use modern array methods
    forQuestsType(type, callback) {
        this.quests.filter((q) => q.type === type).forEach(callback);
    }
}

export default PlayerQuests;
