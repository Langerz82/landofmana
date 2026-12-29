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

// Daily tasks: every player gets a few tasks a day (kill monsters, collect
// loot, deal damage, mine, log -- shared/data/dailytasks.json holds every
// number). They reset at the gameserver's midnight, count up from the same
// gameplay events as quests and achievements (world/taskhandler.js
// processEvent), and complete on their own: XP and gold are given the moment a
// task reaches its target.
//
// A player's tasks are picked and sized when their day starts (from the kinds
// their level allows), then kept for the whole day, so levelling up mid-day
// doesn't change them. They are saved with the character (the "daily" field,
// userserver storageformat.js) so logging out keeps the progress.
//
// The client gets WC_DAILY_TASKS: [secondsUntilReset, [[kind, target,
// progress, xp, gold], ...]] at login, when it asks (CW_REQUEST 5), when a task
// moves (at most once a second, DAMAGE events come with every hit) and at
// once when one completes or the day rolls over.

import Rules from '../../shared/data/dailytasks.json' with { type: 'json' };
import Messages from '../net/message.js';
import { Types } from '../core/common.js';

const SEND_DELAY_MS = 1000;
const COUNT_MAX = 999999999;

// "2026-12-18": the gameserver's calendar day (resets at its midnight).
export function dailyDay(date = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + p(date.getMonth() + 1) + '-' + p(date.getDate());
}

// Seconds until the gameserver's next midnight.
export function secondsUntilReset(now = new Date()) {
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return Math.max(0, Math.ceil((next - now) / 1000));
}

const KINDS = Rules.kinds || {};

// Does this gameplay event count for a task of `kind`?
function matches(kind, event) {
    const rule = KINDS[kind];
    if (!rule || Types.EventType[rule.event] !== event.eventType) return false;
    const obj = event.object || {};
    if (kind === 'loot') return !!obj.enemyDrop; // dropped by a monster
    if (rule.weaponType) return obj.weaponType === rule.weaponType;
    return true;
}

// XP a level-`level` player needs to reach the next level.
function levelXp(level) {
    const L = Math.max(1, Math.min(level, Types.expForLevel.length - 1));
    return Math.max(1, Types.expForLevel[L] - (Types.expForLevel[L - 1] || 0));
}

const roundUp = (v, step) => Math.max(step, Math.ceil(v / step) * step);

// One task of `kind` for a level-`level` player.
export function makeTask(kind, level) {
    const rule = KINDS[kind];
    const step = Math.max(1, Number(rule.roundTo) || 1);
    return {
        kind,
        target: roundUp((Number(rule.base) || 0) + (Number(rule.perLevel) || 0) * level, step),
        progress: 0,
        xp: Math.max(1, Math.floor((levelXp(level) * (Number(Rules.xpPercentOfLevel) || 0)) / 100)),
        gold: Math.max(0, Math.floor((Number(Rules.goldBase) || 0) + (Number(Rules.goldPerLevel) || 0) * level))
    };
}

// The day's tasks for a level-`level` player: perDay different kinds, picked
// at random from those the level allows (minLevel).
export function rollTasks(level, random = Math.random) {
    const kinds = Object.keys(KINDS).filter((k) => level >= (Number(KINDS[k].minLevel) || 0));
    for (let i = kinds.length - 1; i > 0; --i) {
        const j = Math.floor(random() * (i + 1));
        [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
    }
    const n = Math.max(1, Number(Rules.perDay) || 3);
    return kinds.slice(0, n).map((k) => makeTask(k, level));
}

const toCount = (v) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n > 0 ? Math.min(n, COUNT_MAX) : 0;
};

// A saved task, checked; null if it can't be used.
function readTask(t) {
    if (!t || typeof t !== 'object' || !KINDS[t.kind]) return null;
    const target = toCount(t.target);
    if (target <= 0) return null;
    return {
        kind: String(t.kind),
        target,
        progress: Math.min(toCount(t.progress), target),
        xp: toCount(t.xp),
        gold: toCount(t.gold)
    };
}

export default class DailyTasks {
    constructor(player) {
        this.player = player;
        this.day = '';
        this.tasks = [];
        this.sendTimer = null;
    }

    // The saved state ({ day, tasks }) at login: kept if it is today's, else new
    // tasks are picked.
    load(saved) {
        const today = dailyDay();
        const tasks =
            saved && saved.day === today && Array.isArray(saved.tasks)
                ? saved.tasks.map(readTask).filter((t) => t !== null)
                : [];
        if (tasks.length > 0) {
            this.day = today;
            this.tasks = tasks;
        } else {
            this.roll();
        }
    }

    // For the save (user/playerconnection.js).
    toSave() {
        return {
            day: this.day,
            tasks: this.tasks.map((t) => ({
                kind: t.kind,
                target: t.target,
                progress: t.progress,
                xp: t.xp,
                gold: t.gold
            }))
        };
    }

    roll() {
        this.day = dailyDay();
        this.tasks = rollTasks(Math.max(1, parseInt(this.player.level, 10) || 1));
    }

    // A new day since the tasks were picked: pick today's. true if it did.
    ensureToday() {
        if (this.day === dailyDay()) return false;
        this.roll();
        return true;
    }

    // A gameplay event (world/taskhandler.js processEvent).
    onEvent(event) {
        const rolled = this.ensureToday();
        const count = toCount(event.count);
        let changed = false;
        let completed = false;
        if (count > 0) {
            for (const task of this.tasks) {
                if (task.progress >= task.target || !matches(task.kind, event)) continue;
                task.progress = Math.min(task.target, task.progress + count);
                changed = true;
                if (task.progress >= task.target) {
                    this.reward(task);
                    completed = true;
                }
            }
        }
        if (rolled || completed) this.send();
        else if (changed) this.sendSoon();
    }

    // A task reached its target: a chat line (lang.json
    // DAILY_TASK_DONE_<KIND>: "Daily task complete - ... {1}XP Added."), its XP
    // and its gold (which says "<n> gold added" itself).
    reward(task) {
        const p = this.player;
        p.sendPlayer(
            new Messages.Notify('CHAT', 'DAILY_TASK_DONE_' + task.kind.toUpperCase(), [
                task.target,
                task.xp
            ])
        );
        if (task.xp > 0) p.progression.incExp(task.xp);
        if (task.gold > 0) p.items.receiveGold(task.gold);
    }

    // The client asked (CW_REQUEST 5), or the player just logged in. Straight
    // down the connection, like Player.sendAdminMode(): the queue sendPlayer()
    // puts it on is thrown away when the player changes maps, and logging in
    // starts with that.
    send() {
        if (this.sendTimer) {
            clearTimeout(this.sendTimer);
            this.sendTimer = null;
        }
        this.ensureToday();
        const { packetHandler } = this.player;
        if (!packetHandler) return;
        packetHandler.send(new Messages.DailyTasks(secondsUntilReset(), this.tasks).serialize());
    }

    // Progress: at most one update a second.
    sendSoon() {
        if (this.sendTimer) return;
        this.sendTimer = setTimeout(() => {
            this.sendTimer = null;
            if (this.player.connection) this.send();
        }, SEND_DELAY_MS);
        if (this.sendTimer.unref) this.sendTimer.unref();
    }

    // The player left: no update after that.
    stop() {
        if (this.sendTimer) clearTimeout(this.sendTimer);
        this.sendTimer = null;
    }
}
