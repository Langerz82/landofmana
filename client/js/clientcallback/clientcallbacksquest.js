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

// Mixin extracted from clientcallbacks.js: Quests/achievements/dialogue/NPC speech.
// Applied onto ClientCallbacks.prototype via install*(...) call in clientcallbacks.js; not a standalone class.
import Achievement from '../quest/achievement.js';
import Quest, { langLines } from '../quest/quest.js';
import Story, { StoryMode, chapterTitle } from '../quest/story.js';
import { game } from '../context.js';
import Types from '../../shared/js/gametypes.js';
import lang from '../data/langdata.js';

const QuestStatus = Types.QuestStatus;

export function installClientCallbacksQuest(proto) {
    // FIX (maintainability): was a shared inner closure (`const questSpeech = function
    // (quest) {...}`) only reachable from the onQuest handler below; moved to a method. Body
    // unchanged.
    proto.questSpeech = function (quest) {
        const npc = game.getNpcByQuestKind(quest.npcQuestId);
        if (!npc) return;
        if (!Array.isArray(quest.desc) || quest.desc.length === 0) return;

        const p = game.player;

        npc.dialogue = quest.desc.map((l) => l.slice());
        npc.dialogueIndex = 0;
        npc.dialogueDelay = quest.delay;
        npc.reportSpeechEnd = false;
        npc.quest = quest;

        p.dialogueEntity = npc;

        game.showDialogue();
    };

    // data: 13 quest fields + the server's quest text object (see
    // gameserver/js/net/message.js Messages.Quest). Text, variables and delay all
    // come from the server; quests are activated server-side at the end of
    // the offer dialogue and arrive here already STARTED.
    proto.onQuest = function (data) {
        const questId = Number(data[0]);
        let quest = game.player.quests[questId];
        if (!quest) {
            quest = new Quest(data);
            game.player.quests[questId] = quest;
        } else {
            quest.update(data);
        }

        const npc = game.getNpcByQuestKind(quest.npcQuestId);
        if (npc) game.bubbleManager.destroyBubble(npc.id);

        // Completed with a reward to collect: guide the player back to the
        // quest's NPC until the reward is actually handed over (its
        // QUESTS_REWARD speech, see onSpeech) -- a full inventory keeps it.
        // This includes item hand-ins, whose reward comes on the next talk.
        // Nothing to collect, no trip back.
        if (quest.status === QuestStatus.COMPLETE && quest.hasReward)
            game.questReturn[quest.npcQuestId] = true;

        // The "Quest Found" / "Quest Completed" alert comes once, as in the Godot
        // client (quest_callbacks.gd on_quest): when the quest's NPC is talking, at the
        // end of that dialogue (gamedialogue.js); otherwise straight away.
        // (It used to be queued here as well as at the dialogue's end, so a
        // quest given by an NPC showed "Quest Found" twice.)
        if (
            npc &&
            game.player.canInteract(npc) &&
            Array.isArray(quest.desc) &&
            quest.desc.length > 0
        ) {
            this.questSpeech(quest);
            game.questhandler.handleQuest(quest, false); // the quest log only
        } else {
            // Not talking to the quest's NPC (no dialogue): log the change
            // in the chat instead, like the Godot client.
            const states = ['Quest started', 'Quest updated', 'Quest complete'];
            const state = states[Math.min(Math.max(Number(quest.status) || 0, 0), 2)];
            game.chathandler.addNotification(
                state + ': ' + quest.summary + ' (' + quest.progressText() + ')'
            );
            game.questhandler.handleQuest(quest);
        }
    };

    // WC_DAILY_TASKS: [secondsUntilReset, [[kind, target, progress, xp, gold], ...]]
    // (gameserver world/dailytasks.js) -- the quest window's Daily tab.
    proto.onDailyTasks = function (data) {
        game.questhandler.setDailyTasks(data);
    };

    // WC_STORY: [1, ...] where the player stands with the main story
    // (quest/story.js), [2, chapter, chapterId, gold] a chapter's reward.
    proto.onStory = function (data) {
        const type = Number(data[0]);
        if (type === 2) {
            game.userAlarm.alert(
                lang.data['STORY_CHAPTER_DONE'],
                String(lang.data['STORY_CHAPTER_REWARD']).format([chapterTitle(Number(data[1]), data[2]), Number(data[3])]),
                'achievement',
                0,
                null,
                'chapter' // nothing else tells of the reward: shown however late
            );
            return;
        }
        if (type !== 1) return;

        const prev = game.story;
        const story = (game.story = new Story(data.slice(1)));
        game.questhandler.storyChanged();
        // An alert for the next step, and when the player reaches the level for
        // it. Not for the first one after logging in: it's in the quest log.
        if (!prev || story.mode !== StoryMode.FIND) return;
        const next = prev.npcQuestId !== story.npcQuestId;
        const ready = !next && prev.level > 0 && story.level === 0;
        if (!next && !ready) return;
        game.userAlarm.remove('story');
        game.userAlarm.alert(
            lang.data[ready ? 'STORY_READY' : 'STORY_TITLE'], story.description(), 'quest', 6000, null, 'story'
        );
    };

    proto.onAchievement = function (data) {
        // FIX: `data.parseInt();` called the old Array.prototype.parseInt
        // monkey-patch (since removed) without capturing its return value
        // -- it was a no-op even when the method existed, since
        // Achievement.update() (called via `new Achievement(data)` below)
        // already runs its own Utils.ArrayParseInt() on the raw array.
        // Removed rather than converted, since keeping a discarded-result
        // call around is just dead code.
        const achievementId = Number(data[0]);
        const achievement = new Achievement(data);
        game.player.achievements[achievementId] = achievement;
        game.achievementHandler.handleAchievement(achievement);
    };

    // WC_SPEECH (NPC speech / quest dialogue).
    // data: [npcId, langPath, vars(, delay)] -- the gameserver picks
    // the lang entry (gameserver/js/quests/questtext.js) and sends its path; the
    // client retrieves the lang value and fills in the variables. `vars` are
    // the server's positional {0},{1}... values (NPC names etc.). Quest
    // variables (%name%, %count%...) come from the player's active quest
    // belonging to this NPC, if any -- e.g. the server sends just the
    // in-progress text when the player re-talks to the quest's NPC. If this is a
    // quest offer the server activates the quest itself when the dialogue
    // ends and pushes it as a WC_QUEST; showDialogue() reports the end of the
    // dialogue (CW_QUEST) so a player who skipped through doesn't have to
    // wait -- the server ignores it if no offer is pending. `delay` is only
    // sent when it differs from Types.DIALOGUE_DELAY_DEFAULT.
    proto.onSpeech = function (data) {
        const npcId = Number(data[0]);
        const path = data[1];
        const vars = data[2];
        const delay = Number(data[3]);

        const npc = game.getEntityById(npcId);
        const p = game.player;

        // Server-driven npcId with no matching client-side entity (e.g. despawned/unknown) -
        // avoid crashing on the npc.dialogue writes below.
        if (!npc) return;

        // The NPC handing over a quest reward (gameserver
        // EntityQuests.giveReward()): collected, no more going back to it.
        // (Not sent when the inventory is full -- the reward stays pending.)
        if (Array.isArray(path) && path[0] === 'QUESTS_REWARD')
            delete game.questReturn[npc.npcQuestId];

        // The quest this speech is about: an authored quest's text path
        // names it (['QUESTS', '<quest id>', <stage>]), so use that one --
        // it stays right even if this NPC's npcQuestId no longer matches
        // the player's copy of the quest (NPC ids change with a map's spawn
        // order), or the NPC has more than one quest in progress. Generated
        // quests use shared text paths, so they're still found by NPC.
        const quests = p.quests || {};
        const byPath =
            Array.isArray(path) && path[0] === 'QUESTS'
                ? quests[Number(path[1])]
                : null;
        const quest =
            byPath && byPath.status !== QuestStatus.COMPLETE
                ? byPath
                : Object.values(quests).find(
                      (q) =>
                          q.npcQuestId === npc.npcQuestId &&
                          q.status !== QuestStatus.COMPLETE
                  );
        const message = langLines(
            path,
            quest ? Object.assign(quest.getVars(), vars) : vars
        );
        if (message.length === 0) return;

        npc.dialogue = message;
        npc.dialogueIndex = 0;
        npc.dialogueDelay = delay > 0 ? delay : undefined;
        npc.reportSpeechEnd = true;

        p.dialogueEntity = npc;

        game.showDialogue();
    };
}
