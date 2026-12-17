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

import EntityMoving from '../entity/entitymoving/entitymoving.js';
import Messages from '../message.js';
// Achievements are kept as one running total each; the rank is worked out
// from it (shared/js/achievementtotals.js, which also holds the definitions,
// shared/data/achievements.json).
import {
    ACHIEVEMENTS as AchievementJson,
    ACHIEVEMENT_TOTAL_MAX,
    achievementProgress
} from '../../shared/js/achievementtotals.js';
import { Types } from '../common.js';
// FIX: processAchievement() below calls Utils.getNumShortHand() but Utils
// was never imported -- threw ReferenceError every time a player completed
// an achievement rank.
import Utils from '../utils.js';


//var AchievementData = AchievementJson;

// An achievement: { index, total, data } -- total is the running total
// (everything counted towards it, ever), data its definition. The rank and the
// progress in it are worked out from total (achievementProgress).
export function getAchievementObject(arr) {
    const self = {};
    // view: { rank, count } to send instead of the current progress (a rank's
    // completion, see processAchievement).
    self.toArray = function (obj, view) {
        const p = view || achievementProgress(obj.index, obj.total);
        return [
            obj.index,
            obj.data.type,
            p.rank,
            obj.data.objectType,
            obj.data.objectKind,
            p.count,
            obj.data.objectCount[p.rank]
        ];
    };
    // The client still gets [index, type, rank, objectType, objectKind,
    // count in that rank, that rank's objectCount], as before totals.
    self.toClient = function (obj, view) {
        return obj.toArray(obj, view);
    };
    // Saved: [index, total].
    self.toRedis = function (obj) {
        return [obj.index, obj.total];
    };

    if (!arr) return self;
    self.index = parseInt(arr[0]);
    self.total = Math.max(0, parseInt(arr[1]) || 0);
    self.data = arr[2];
    return self;
}

// A saved achievement: [index, total].
export function getSavedAchievement(arr) {
    const data = [arr[0], arr[1], AchievementJson[arr[0]]];
    return getAchievementObject(data);
}

export function getInitAchievements() {
    const achievements = [];
    const len = AchievementJson.length;
    for (let i = 0; i < len; ++i) {
        achievements.push(getAchievementObject([i, 0, AchievementJson[i]]));
    }
    return achievements;
}

export function PlayerEvent(eventType, object, count) {
    const playerEvent = {};
    playerEvent.eventType = eventType;
    playerEvent.object = object;
    playerEvent.count = count;
    return playerEvent;
}

// PERF: these 5 condition checks used to be anonymous closures allocated
// fresh on every single processEvent() call (once per KILLMOB/DAMAGE/
// LOOTITEM/USE_NODE/HARVEST event -- see callbacks/mobcallback.js's
// per-kill calls, and per-loot/per-harvest elsewhere), regardless of
// whether any achievement in the player's list actually matched. None of
// them close over anything but their own (achievement, event) parameters
// plus `player` (only used by the USE_NODE/HARVEST checks, for
// hasWeaponType), so they're hoisted here to module scope and built once,
// with `player` passed in as an explicit third argument instead of being
// captured.
const isKillMobAchievement = (achievement, event) =>
    achievement.data.type === Types.EventType.KILLMOB &&
    (achievement.data.objectKind === 0 ||
        achievement.data.objectKind === event.object.kind);

const isLootItemAchievement = (achievement, event) =>
    achievement.data.type === Types.EventType.LOOTITEM &&
    event.object.hasOwnProperty('enemyDrop');

const isDamageAchievement = (achievement, event) =>
    achievement.data.type === Types.EventType.DAMAGE;

const isUseNodeWeaponAchievement = (achievement, event, player) => {
    if (achievement.data.type === Types.EventType.USE_NODE) {
        const wtype = event.object.weaponType;
        return (
            player.items.hasWeaponType(wtype) &&
            wtype === achievement.data.data1
        );
    }
    return false;
};

const isHarvestAxeAchievement = (achievement, event, player) => {
    if (achievement.data.type === Types.EventType.HARVEST) {
        const wtype = event.object.weaponType;
        return player.items.hasWeaponType(wtype) && wtype === 'axe';
    }
    return false;
};

//   {"type": 1, "rank": 1, "objectType": 2, "objectKind": 0, "count": 10},
class TaskHandler {
    // NOTE: was `const i=0;` here, unused -- dead even under the old `var i=0;`
    // this was ported from (nothing in the constructor ever read it).
    constructor() {
        this.data = AchievementJson;
    }

    processEvent(player, playerEvent) {
        const quests = player.quests;
        switch (playerEvent.eventType) {
            case Types.EventType.KILLMOB:
                const target = playerEvent.object;
                target.questDrops = {};
                quests.forQuestsType(
                    Types.QuestType.KILLMOBKIND,
                    function (quest) {
                        quests.questAboutKill(target, quest);
                    }
                );
                quests.forQuestsType(
                    Types.QuestType.GETITEMKIND,
                    function (quest) {
                        quests.questAboutItemCheck(target, quest);
                    }
                );
                break;
            case Types.EventType.LOOTITEM:
                quests.forQuestsType(
                    Types.QuestType.GETITEMKIND,
                    function (quest) {
                        if (
                            quest.object2.kind ===
                            playerEvent.object.kind - 1000
                        ) {
                            quests.questAboutItem(quest);
                        }
                    }
                );
                break;
            case Types.EventType.USE_NODE:
                quests.forQuestsType(Types.QuestType.USENODE, function (quest) {
                    if (
                        quest.object.kind === playerEvent.object.kind &&
                        quest.data1 === playerEvent.object.level
                    )
                        quests.questAboutUseNode(quest);
                });
                break;
        }

        // PERF: was `for (const achievement of player.achievements)`, with
        // processAchievement() below recovering the achievement's index via
        // `player.achievements.indexOf(achievement)` -- an O(n) linear scan
        // repeated on every one of the 5 processAchievement() calls per
        // achievement per event (so O(n^2) overall across a player's whole
        // achievement list, up to achievementIndexMax=99 entries per
        // format.js). .entries() keeps the same for-of shape as the
        // original while handing back the index for free, same as a plain
        // indexed loop would.
        // FIX: isUseNodeWeaponAchievement was listed twice (identical args),
        // so every USE_NODE event double-processed that one achievement --
        // double-counting its progress and double-paying its XP reward.
        // Removed the duplicate call; only 5 distinct conditions are defined
        // above, so there was no missing 6th check to restore.
        for (const [ti, achievement] of player.achievements.entries()) {
            this.processAchievement(
                player,
                playerEvent,
                achievement,
                ti,
                isKillMobAchievement,
                2
            );
            this.processAchievement(
                player,
                playerEvent,
                achievement,
                ti,
                isLootItemAchievement,
                5
            );
            this.processAchievement(
                player,
                playerEvent,
                achievement,
                ti,
                isDamageAchievement,
                0.02
            );
            this.processAchievement(
                player,
                playerEvent,
                achievement,
                ti,
                isUseNodeWeaponAchievement,
                5
            );
            this.processAchievement(
                player,
                playerEvent,
                achievement,
                ti,
                isHarvestAxeAchievement,
                5
            );
        }
    }

    // Adds this event to the achievement's running total, and for every rank
    // that completes: the completion message, the chat line and the XP (as
    // before totals -- same ranks, same thresholds, same order). Counting
    // carries on past the last rank (the leaderboard score); a maxed
    // achievement just sends nothing more.
    processAchievement(
        player,
        event,
        achievement,
        ti,
        condition,
        expMultiplier
    ) {
        if (event.eventType !== achievement.data.type) return;

        if (!condition(achievement, event, player)) return;

        const add = Number(event.count);
        if (!(add > 0)) return;

        const before = achievementProgress(achievement.index, achievement.total);
        achievement.total = Math.min(
            ACHIEVEMENT_TOTAL_MAX,
            Math.floor(achievement.total + add)
        );
        const after = achievementProgress(achievement.index, achievement.total);

        if (before.maxed) return; // already complete: only the total grows

        for (let r = before.completed; r < after.completed; ++r) {
            const objectCount = achievement.data.objectCount[r];
            // Rank r complete (the client shows "Achievement Completed").
            player.sendPlayer(
                new Messages.Achievement(achievement, { rank: r, count: objectCount })
            );

            const xp = ~~(objectCount * expMultiplier);
            const chatAchievement = 'ACHIEVEMENTS_' + ti + '_COMPLETE';
            const objectCountFmt = Utils.getNumShortHand(objectCount, 0);

            player.incExp(xp);
            player.sendPlayer(
                new Messages.Notify('CHAT', chatAchievement, [
                    objectCountFmt,
                    xp
                ])
            );
        }

        // The progress now -- unless the last rank just completed (that
        // message above already shows it complete).
        if (!after.maxed) player.sendPlayer(new Messages.Achievement(achievement));
    }
}

export default TaskHandler;
