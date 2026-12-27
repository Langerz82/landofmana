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

import Messages from '../net/message.js';
// Achievements are kept as one running total each; the rank is worked out
// from it (shared/js/achievementtotals.js, which also holds the definitions,
// shared/data/achievements.json).
import {
    ACHIEVEMENTS as AchievementJson,
    ACHIEVEMENT_TOTAL_MAX,
    achievementProgress,
    achievementRankXp,
    achievementXpOwed
} from '../../shared/js/achievementtotals.js';
import { Types } from '../core/common.js';
import Utils from '../../shared/server/serverutils.js';

// An achievement: { index, total, xpPaid, data } -- total is the running total
// (everything counted towards it, ever), xpPaid the XP given for it so far,
// data its definition. The rank and the progress in it are worked out from
// total (achievementProgress).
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
    // For the client: [index, type, rank, objectType, objectKind, count in that
    // rank, that rank's objectCount].
    self.toClient = function (obj, view) {
        return obj.toArray(obj, view);
    };
    // Saved: [index, total, xpPaid].
    self.toRedis = function (obj) {
        return [obj.index, obj.total, obj.xpPaid];
    };

    if (!arr) return self;
    self.index = parseInt(arr[0]);
    self.total = Math.max(0, parseInt(arr[1]) || 0);
    self.xpPaid = Math.max(0, parseInt(arr[2]) || 0);
    self.data = arr[3];
    return self;
}

// A saved achievement: [index, total, xpPaid].
export function getSavedAchievement(arr) {
    const data = [arr[0], arr[1], arr[2], AchievementJson[arr[0]]];
    return getAchievementObject(data);
}

export function getInitAchievements() {
    const achievements = [];
    const len = AchievementJson.length;
    for (let i = 0; i < len; ++i) {
        achievements.push(getAchievementObject([i, 0, 0, AchievementJson[i]]));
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

const isKillMobAchievement = (achievement, event) =>
    achievement.data.type === Types.EventType.KILLMOB &&
    (achievement.data.objectKind === 0 ||
        achievement.data.objectKind === event.object.kind);

const isLootItemAchievement = (achievement, event) =>
    achievement.data.type === Types.EventType.LOOTITEM &&
    Object.hasOwn(event.object, 'enemyDrop');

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
        return player.items.getWeaponType() === 'axe';
    }
    return false;
};

class TaskHandler {
    constructor() {
        this.data = AchievementJson;
    }

    processEvent(player, playerEvent) {
        // Daily tasks count the same events (world/dailytasks.js).
        if (player.daily) player.daily.onEvent(playerEvent);
        const quests = player.quests;
        switch (playerEvent.eventType) {
            case Types.EventType.KILLMOB: {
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
            }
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
                    // Each kind of node is its own kind (shared/data/nodes.json),
                    // so a quest names the kind to use; the node's level doesn't matter.
                    if (quest.object.kind === playerEvent.object.kind)
                        quests.questAboutUseNode(quest);
                });
                break;
            case Types.EventType.LEVELUP:
                quests.forQuestsType(Types.QuestType.LEVELUP, function (quest) {
                    quests.questAboutLevelUp(quest);
                });
                break;
        }

        for (const [ti, achievement] of player.achievements.entries()) {
            this.processAchievement(
                player,
                playerEvent,
                achievement,
                ti,
                isKillMobAchievement
            );
            this.processAchievement(
                player,
                playerEvent,
                achievement,
                ti,
                isLootItemAchievement
            );
            this.processAchievement(
                player,
                playerEvent,
                achievement,
                ti,
                isDamageAchievement
            );
            this.processAchievement(
                player,
                playerEvent,
                achievement,
                ti,
                isUseNodeWeaponAchievement
            );
            this.processAchievement(
                player,
                playerEvent,
                achievement,
                ti,
                isHarvestAxeAchievement
            );
        }
    }

    // A mob was killed by `killer`: the party members around it have it counted
    // for their kill quests too. As with the party's extra XP
    // (PlayerProgression.getExpBonus()), only those on the same map with the
    // spot in view. Achievements, daily tasks and quest items stay the killer's.
    sharePartyKill(killer, mob) {
        if (!killer.party) return;
        killer.party.forEachPlayer((member) => {
            if (member === killer || member.isDead) return;
            if (member.map !== mob.map || !member.isInScreen([mob.x, mob.y])) return;
            member.quests.forQuestsType(Types.QuestType.KILLMOBKIND, (quest) =>
                member.quests.questAboutKill(mob, quest)
            );
        });
    }

    // Adds this event to the achievement's running total. For every rank that
    // completes: the completion message (the client's "Achievement Completed")
    // and the chat line.
    //
    // XP: the achievement is owed the XP of all its completed ranks under the
    // current rules (achievementXpOwed: objectCount x xpMultiplier from
    // achievements.json); it gets what it is owed minus what it was already
    // given (xpPaid), never less than nothing. Normally that is exactly the XP
    // of the ranks just completed. After the thresholds or the XP change: ranks
    // that were already paid for are not paid again (the completion still
    // shows, without XP), and anything more it is now owed is paid as a top-up
    // on its next event. XP is never taken back.
    //
    // Counting carries on past the last rank (the leaderboard score).
    processAchievement(player, event, achievement, ti, condition) {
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

        let toPay = Math.max(
            0,
            achievementXpOwed(achievement.index, achievement.total) - achievement.xpPaid
        );
        const pay = (xp) => {
            if (xp <= 0) return;
            player.progression.incExp(xp);
            achievement.xpPaid = Math.min(ACHIEVEMENT_TOTAL_MAX, achievement.xpPaid + xp);
            toPay -= xp;
        };

        for (let r = before.completed; r < after.completed; ++r) {
            const objectCount = achievement.data.objectCount[r];
            // Rank r complete (the client shows "Achievement Completed").
            player.sendPlayer(
                new Messages.Achievement(achievement, { rank: r, count: objectCount })
            );
            // This rank's XP, as far as the achievement is still owed XP.
            const xp = Math.min(achievementRankXp(achievement.index, r), toPay);
            pay(xp);
            // The chat line only when XP was given (it says "{1}XP Added").
            if (xp > 0) {
                player.sendPlayer(
                    new Messages.Notify('CHAT', 'ACHIEVEMENTS_' + ti + '_COMPLETE', [
                        Utils.getNumShortHand(objectCount, 0),
                        xp
                    ])
                );
            }
        }

        // Owed more than the ranks just completed (the rules changed in the
        // player's favour): the difference, once.
        if (toPay > 0) {
            const xp = toPay;
            pay(xp);
            player.sendPlayer(new Messages.Notify('CHAT', 'ACHIEVEMENT_XP_TOPUP', [xp]));
        }

        // The progress now -- unless the last rank just completed (that
        // message above already shows it complete) or it was complete already.
        if (!after.maxed) player.sendPlayer(new Messages.Achievement(achievement));
    }
}

export default TaskHandler;
