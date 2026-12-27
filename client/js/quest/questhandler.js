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

// Converted from AMD (define) + Class.extend to a native ES6 module/class.
import MobData from '../data/mobdata.js';
import ItemLoot from '../data/itemlootdata.js';
import { NodeData } from '../data/entitykinddata.js';
import { game } from '../context.js';
import Types from '../../shared/js/gametypes.js';
import lang from '../data/langdata.js';

// FIX (conversion): 'QuestType' used to be a bare cross-script global; see clientcallbacks.js for
// the full explanation. Aliased from Types.QuestType now that gametypes.js is a real ES module.
const QuestType = Types.QuestType;

export default class QuestHandler {
    constructor(game) {
        this.game = game;
        this.hideDelay = 5000; //How long the notification shows for.
        this.showlog = false;

        const self = this;
        this.jqCloseButton = $('#questCloseButton');
        this.jqQuestLog = $('#questlog');
        this.jqQuestLogInfoBody = $('#questLogInfo tbody');
        this.jqStory = $('#questStory');
        this.jqCloseButton.click(function (event) {
            self.toggleShowLog();
        });

        // QUESTS / DAILY tabs. Daily tasks: [{ kind, target, progress, xp,
        // gold }] from WC_DAILY_TASKS (gameserver world/dailytasks.js), and
        // when they reset (Date.now() ms).
        this.tab = 'quests';
        this.daily = null;
        this.dailyResetAt = 0;
        this.dailyTimer = null;
        this.jqTabQuests = $('#questTabQuests');
        this.jqTabDaily = $('#questTabDaily');
        this.jqQuestLogScroll = $('#questLogScroll');
        this.jqDaily = $('#questDaily');
        this.jqDailyList = $('#questDailyList');
        this.jqDailyReset = $('#questDailyReset');
        this.jqTabQuests.click(function () {
            self.showTab('quests');
        });
        this.jqTabDaily.click(function () {
            self.showTab('daily');
        });
    }

    // ------------------------------------------------------- daily tasks

    // "Kill 30 monsters" (lang.json DAILY_TASK_<KIND>).
    static dailyTaskText(task) {
        const key = 'DAILY_TASK_' + String(task.kind).toUpperCase();
        const text = lang.data[key];
        return text ? text.format([task.target]) : task.kind + ' ' + task.target;
    }

    // WC_DAILY_TASKS: [secondsUntilReset, [[kind, target, progress, xp, gold], ...]].
    setDailyTasks(data) {
        const seconds = Number(data[0]) || 0;
        const rows = Array.isArray(data[1]) ? data[1] : [];
        const tasks = rows
            .filter((r) => Array.isArray(r) && r.length >= 5)
            .map((r) => ({
                kind: String(r[0]),
                target: Number(r[1]) || 0,
                progress: Number(r[2]) || 0,
                xp: Number(r[3]) || 0,
                gold: Number(r[4]) || 0
            }));

        // A task that just reached its target (same day's list): the alert.
        const prev = this.daily;
        const sameDay =
            prev &&
            prev.length === tasks.length &&
            prev.every((t, i) => t.kind === tasks[i].kind && t.target === tasks[i].target);
        let justDone = 0;
        if (sameDay) {
            tasks.forEach((t, i) => {
                if (t.progress >= t.target && prev[i].progress < prev[i].target) {
                    justDone++;
                    const reward = (lang.data['DAILY_TASK_REWARD'] || '{0} XP, {1} gold').format([t.xp, t.gold]);
                    game.userAlarm.alert(
                        lang.data['DAILY_TASK_COMPLETE'] || 'Daily Task Complete',
                        QuestHandler.dailyTaskText(t) + ' - ' + reward,
                        'quest'
                    );
                }
            });
        }

        this.daily = tasks;
        this.dailyResetAt = Date.now() + seconds * 1000;

        // The last of the day's tasks just completed: one more alert, after
        // that task's own (the alert box shows them in turn).
        if (justDone > 0 && tasks.length > 0 && tasks.every((t) => t.progress >= t.target)) {
            game.userAlarm.alert(
                lang.data['DAILY_TASKS_ALL_DONE'] || 'All Daily Tasks Complete',
                (lang.data['DAILY_TASKS_ALL_DONE_TEXT'] || 'Well done! New tasks in {0}.').format([
                    QuestHandler.timeLeftText(this.dailyResetAt)
                ]),
                'quest'
            );
        }
        if (this.showlog && this.tab === 'daily') this.renderDaily();
    }

    showTab(tab) {
        this.tab = tab === 'daily' ? 'daily' : 'quests';
        const daily = this.tab === 'daily';
        this.jqTabQuests.toggleClass('active', !daily);
        this.jqTabDaily.toggleClass('active', daily);
        this.jqQuestLogScroll.toggle(!daily);
        this.jqDaily.prop('hidden', !daily);
        this.stopDailyTimer();
        if (daily) {
            if (this.game.client) this.game.client.sendDailyTasks(); // fresh copy
            this.renderDaily();
            // Keep the "New tasks in ..." line current while it is open.
            this.dailyTimer = setInterval(() => this.renderDailyReset(), 30000);
        }
    }

    stopDailyTimer() {
        if (this.dailyTimer) clearInterval(this.dailyTimer);
        this.dailyTimer = null;
    }

    renderDaily() {
        this.jqDailyList.empty();
        if (!this.daily) {
            this.jqDailyList.append($('<p>').text('Loading...'));
        } else {
            for (const t of this.daily) {
                const done = t.progress >= t.target;
                const pct = t.target > 0 ? Math.min(100, Math.round((100 * t.progress) / t.target)) : 0;
                const reward = (lang.data['DAILY_TASK_REWARD'] || '{0} XP, {1} gold').format([t.xp, t.gold]);
                // .text() everywhere: nothing here is parsed as HTML
                const row = $('<div>', { class: 'dailytask' + (done ? ' done' : '') }).append(
                    $('<div>', { class: 'dailytask-top' }).append(
                        $('<span>').text(QuestHandler.dailyTaskText(t)),
                        $('<span>', { class: 'dailytask-progress' }).text(
                            done ? 'Done' : t.progress + ' / ' + t.target
                        )
                    ),
                    $('<div>', { class: 'dailytask-bar' }).append($('<div>').css('width', pct + '%')),
                    $('<div>', { class: 'dailytask-reward' }).text(reward)
                );
                this.jqDailyList.append(row);
            }
        }
        this.renderDailyReset();
    }

    // "5h 12m" until `at` (Date.now() ms).
    static timeLeftText(at) {
        const left = Math.max(0, Math.round((at - Date.now()) / 60000));
        return left >= 60 ? Math.floor(left / 60) + 'h ' + (left % 60) + 'm' : left + 'm';
    }

    // "New tasks in 5h 12m".
    renderDailyReset() {
        if (!this.daily) {
            this.jqDailyReset.text('');
            return;
        }
        const when = QuestHandler.timeLeftText(this.dailyResetAt);
        this.jqDailyReset.text((lang.data['DAILY_TASKS_RESET'] || 'New tasks in {0}').format([when]));
        // Past the reset: ask for the new day's tasks.
        if (this.dailyResetAt <= Date.now() && this.game.client) this.game.client.sendDailyTasks();
    }

    show() {
        this.quests = this.game.player.quests;
    }

    getNPCQuest(questId) {
        return Object.values(this.quests).find((q) => q.id === questId);
    }

    toggleShowLog() {
        this.showlog = !this.showlog;
        if (this.showlog) {
            this.questReloadLog();
            this.questShowLog();
            this.showTab(this.tab);
        } else {
            this.questHideLog();
        }
    }

    // The main story's place at the top of the quest log (quest/story.js):
    // chapter, how much of it is done, and what to do next.
    renderStory() {
        const story = game.story;
        this.jqStory.prop('hidden', !story);
        if (!story) return;
        // .text(): nothing here is parsed as HTML
        this.jqStory.empty().append(
            $('<div>', { class: 'queststory-top' }).append(
                $('<span>').text(story.title()),
                $('<span>', { class: 'queststory-progress' }).text(story.progress())
            ),
            $('<div>', { class: 'queststory-text' }).text(story.description())
        );
    }

    storyChanged() {
        if (this.showlog) this.renderStory();
    }

    questReloadLog() {
        this.renderStory();
        this.quests = game.player.quests;
        this.jqQuestLogInfoBody.find('tr:gt(0)').remove();

        const questIds = Object.keys(this.quests);
        for (let i = 0; i < questIds.length; ++i) {
            const quest = this.quests[questIds[i]];
            if (quest.status === 2) {
                $('#questLogInfo .qd' + quest.id).remove();
                continue;
            }

            let progress = quest.count + ' / ' + quest.object.count;
            if (quest.type === QuestType.GETITEMKIND) {
                progress = quest.count + ' / ' + quest.object2.count;
            }

            let spriteName;
            let itemData;
            let idName;
            if (quest.type === QuestType.GETITEMKIND) {
                const kind = quest.object2.kind;
                itemData = ItemLoot[kind];
                // FIX: `let spriteName` here shadowed the outer `var spriteName` (declared above), so the outer
                // one used later (spritesets lookup, %sprite% replace) stayed undefined for GETITEMKIND quests
                spriteName = itemData.sprite;
                spriteName = game.sprites['itemloot'].file;
                idName = itemData.name.toLowerCase();
            }
            if (quest.type === QuestType.KILLMOBKIND) {
                const mobData = MobData.Kinds[quest.object.kind];
                spriteName = mobData.spriteName;
                idName = spriteName.toLowerCase();
            }
            if (quest.type === QuestType.USENODE) {
                spriteName = NodeData.getSpriteName(quest.object.kind);
                idName = spriteName.toLowerCase();
            }

            const sprite = this.game.spritesets[0][spriteName];
            let sprite_content = '<div class="img quest-img-%idName%"></div>';
            if (quest.type === QuestType.USENODE) {
                sprite_content =
                    '<div class="img quest-img-%idName%" style="background-image: url(\'' +
                    sprite.filepath +
                    '\')"></div>';
            } else if (quest.type === QuestType.GETITEMKIND) {
                sprite_content =
                    '<div class="img quest-img-%idName%" style="background-image: url(\'img/2/sprites/%sprite%\')"></div>';
            } else if (quest.type === QuestType.KILLMOBKIND) {
                sprite_content =
                    '<div class="img quest-img-%idName%" style="background-image: url(\'' +
                    sprite.filepath +
                    '\')"></div>';
            }

            sprite_content = sprite_content.replace(/%idName%/g, idName);
            sprite_content = sprite_content.replace(/%sprite%/g, spriteName);

            this.jqQuestLogInfoBody.append(
                "<tr id='qd" +
                    quest.id +
                    "'" +
                    (quest.story ? " class='storyquest'" : '') +
                    '>' +
                    "<td class='frame-stroke1'>" +
                    sprite_content +
                    '</td>' +
                    "<td class='frame-stroke1'>" +
                    quest.summary +
                    '</td>' +
                    "<td class='frame-stroke1'>" +
                    progress +
                    '</td>' +
                    '</tr>'
            );

            if (quest.type === QuestType.GETITEMKIND) {
                $('.quest-img-' + idName).css({
                    'background-position':
                        '-' +
                        itemData.offset[0] * 32 +
                        'px -' +
                        itemData.offset[1] * 32 +
                        'px',
                    width: '32px',
                    height: '32px'
                });
            }
            if (quest.type === QuestType.KILLMOBKIND) {
                const x =
                    (sprite.animationData['idle_down'].length - 1) *
                        sprite.width *
                        2 +
                    sprite.width / 2;
                const y =
                    sprite.animationData['idle_down'].row * sprite.height * 2 +
                    sprite.height / 2;

                const offset = '-' + x + 'px -' + y + 'px';
                $('.quest-img-' + idName).css({
                    'background-position': offset,
                    width: sprite.width + 'px',
                    height: sprite.height + 'px'
                });
            }
            if (quest.type === QuestType.USENODE) {
                const animName = 'idle_down';
                const x =
                    (sprite.animationData[animName].length - 1) *
                        sprite.width *
                        2 +
                    sprite.width / 2;
                const y =
                    sprite.animationData[animName].row * sprite.height * 2 +
                    sprite.height / 2;

                const offset = '-' + x + 'px -' + y + 'px';
                $('.quest-img-' + idName).css({
                    'background-position': offset,
                    width: sprite.width + 'px',
                    height: sprite.height + 'px'
                });
            }
        }
    }

    questShowLog() {
        this.jqQuestLog.css('display', 'block');
        this.jqCloseButton.css('display', 'block');
    }

    questHideLog() {
        this.jqQuestLog.css('display', 'none');
        this.jqCloseButton.css('display', 'none');
        this.stopDailyTimer();
    }

    // A quest started / changed: the "Quest Found" / "Quest Completed" alert
    // (unless alarm is false) and the quest log.
    handleQuest(quest, alarm = true) {
        this.quests = this.game.player.quests;
        const type = quest.status;

        if (type === 0) {
            if (alarm) game.userAlarm.alert('Quest Found', quest.summary, 'quest');
            this.questReloadLog();
        } else if (type === 2) {
            if (alarm) game.userAlarm.alert('Quest Completed', quest.summary, 'quest');
            quest = null;
            this.questReloadLog();
        }

        if (this.showlog) {
            this.questReloadLog();
            this.questShowLog();
        }
    }

    // Whether the player has a quest of this NPC's still to finish.
    hasOpenQuestOf(npcQuestId) {
        return Object.values(this.game.player.quests).some(
            (q) => q && q.npcQuestId === npcQuestId && q.status !== Types.QuestStatus.COMPLETE
        );
    }

    talkToNPC(npc) {
        this.game.client.sendTalkToNPC(npc.type, npc.id);
    }
}
