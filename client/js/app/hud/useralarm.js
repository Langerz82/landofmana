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
import { game } from '../../context.js';

// The game's alert box (quest found / completed, achievements, level ups, the
// welcome tip), made to look and behave like the Godot client's alarm box
// (godot-client/scripts/ui/hud.gd alarm() / _process()):
//   - a dark panel with the window border, a gold-framed icon on the left and
//     a gold title over the message (quest.css #useralarm);
//   - one alert at a time, ALARM_GAP_MS apart: the rest wait in a queue. Each is
//     shown ALARM_SHOW_MS (or its own time) and fades out over the last
//     ALARM_FADE_MS;
//   - news (an alert with no tag: a level up, a quest completed...) is shown
//     while it is news. It goes before the tagged ones, which stay true until
//     something replaces them (tips, where the story goes next). While it waits,
//     the alert showing goes early: other news after ALARM_BUSY_MS, a tagged one
//     after half its time. News still waiting after ALARM_STALE_MS isn't shown at
//     all (time under a dialogue or a loading map doesn't count);
//   - never over an NPC dialogue (#npcDialog on screen) or while a map loads.
//     This is checked on every tick (as Godot does each frame), so it can't get
//     stuck: a dialogue opening takes a showing alert away, and the next alert
//     waits ALARM_DELAY_MS after the dialogue closes. The alert taken away comes
//     back for the time it had left, unless it was already up for half its time:
//     starting over each time, a tip came back after every NPC talked to.
//
// alert(title, text, kind, ms, icon, tag): kind picks the menu bar icon ("quest",
// "achievement", "levelup" = the player icon); icon {url, x, y, size, sheetW,
// sheetH}, when given, replaces it (skill level ups show the skill's icon);
// tag names the alert so remove(tag) can take it away again; one with the same
// tag and text as an alert still waiting or showing isn't added again.

const ALARM_GAP_MS = 500; // wait before each alert
const ALARM_DELAY_MS = 1000; // the same after a dialogue closes
const ALARM_SHOW_MS = 4000; // how long an alert stays up
const ALARM_BUSY_MS = 2500; // the same for news with more news waiting
const ALARM_STALE_MS = 10000; // news that has waited this long is old
const ALARM_FADE_MS = 400; // fade-out at the end
const TICK_MS = 50;
const ICON_SIZE = 68; // px, inside the 72px gold frame

// Cells (32px) of img/common/menuicons.png (512x96) -- the menu bar's icons,
// the same ones the Godot client uses (hud.gd _show_alarm).
const MENU_ICONS = { url: 'img/common/menuicons.png', size: 32, sheetW: 512, sheetH: 96 };
const KIND_ICONS = { quest: [352, 0], achievement: [448, 0], levelup: [128, 0] };

const isNews = (a) => a.tag === '';

export default class UserAlarm {
    constructor() {
        this.jqAlarm = $('#useralarm');
        this.jqAlarm.html(
            '<div class="useralarm-frame"><div class="useralarm-icon"></div></div>' +
                '<div class="useralarm-body"><div class="useralarm-title"></div>' +
                '<div class="useralarm-text"></div></div>'
        );
        this.jqIcon = this.jqAlarm.find('.useralarm-icon');
        this.jqTitle = this.jqAlarm.find('.useralarm-title');
        this.jqText = this.jqAlarm.find('.useralarm-text');
        this.jqDialogue = $('#npcDialog');

        // News first: [{ title, text, kind, ms (left to show), total, icon, tag, at (queued) }]
        this.queue = [];
        this.current = null; // the alert showing
        this.until = 0; // when the showing alert ends
        this.readyAt = 0; // earliest time the next alert may show (0 = not set)
        this.blockedAt = 0; // last time alerts were held back (blocked())
        this.ticker = null;
    }

    /** Queues an alert (see the top of this file). */
    alert(title, text, kind, ms, icon, tag) {
        const same = (a) => !!a && a.tag === tag && a.text === text;
        if (tag && (same(this.current) || this.queue.some(same))) return;
        const total = ms > 0 ? ms : ALARM_SHOW_MS;
        const a = {
            title: title || '',
            text: text || '',
            kind: kind || '',
            ms: total,
            total: total,
            icon: icon || null,
            tag: tag || '',
            at: Date.now()
        };
        // Behind the rest of its kind: news before the first tagged alert.
        const tagged = isNews(a) ? this.queue.findIndex((q) => !isNews(q)) : -1;
        this.queue.splice(tagged < 0 ? this.queue.length : tagged, 0, a);
        this.start();
    }

    /** Puts the alert that was showing back, in front of the rest of its kind. */
    putBack(a) {
        const tagged = isNews(a) ? 0 : this.queue.findIndex((q) => !isNews(q));
        this.queue.splice(tagged < 0 ? this.queue.length : tagged, 0, a);
    }

    newsWaiting() {
        return this.queue.length > 0 && isNews(this.queue[0]);
    }

    /** Takes away the alerts tagged `tag`: waiting ones, and (unless waitingOnly) the one showing. */
    remove(tag, waitingOnly) {
        if (!tag) return;
        this.queue = this.queue.filter((a) => a.tag !== tag);
        if (waitingOnly) return;
        if (this.current && this.current.tag === tag) {
            this.current = null;
            this.jqAlarm.hide();
            this.readyAt = Date.now() + ALARM_GAP_MS;
            this.start();
        }
    }

    /** Old call: a message with no title (shown as text, not HTML). */
    alarm(str, delay) {
        this.alert('', str, '', delay);
    }

    alarmQueue(str, delay) {
        this.alarm(str, delay);
    }

    // hide() / show(): called as an NPC dialogue starts / ends (gamedialogue.js).
    // Whether alerts wait is decided by blocked() on every tick, so these only
    // make the queue react straight away.
    hide() {
        this.tick();
    }

    show() {
        this.start();
    }

    /** An NPC dialogue is on screen, or a map is loading. */
    blocked() {
        if (this.jqDialogue.length && this.jqDialogue.is(':visible')) return true;
        const g = typeof game !== 'undefined' ? game : null;
        return !!(g && g.started && typeof g.mapStatus === 'number' && g.mapStatus < 2);
    }

    start() {
        if (!this.ticker) this.ticker = setInterval(() => this.tick(), TICK_MS);
        this.tick();
    }

    stop() {
        if (this.ticker) clearInterval(this.ticker);
        this.ticker = null;
    }

    tick() {
        const now = Date.now();
        const blocked = this.blocked();
        if (blocked) this.blockedAt = now;
        else
            this.queue = this.queue.filter(
                (a) => !isNews(a) || now - Math.max(a.at, this.blockedAt) < ALARM_STALE_MS
            );
        if (this.current) {
            let left = this.until - now;
            if (blocked) {
                // A dialogue started: show the rest of this alert afterwards,
                // unless there was time to read it (see the top of this file).
                if (left > this.current.total / 2) {
                    this.current.ms = left;
                    this.putBack(this.current);
                }
                this.current = null;
                this.jqAlarm.hide();
                this.readyAt = 0;
                return;
            }
            const enough = isNews(this.current) ? ALARM_BUSY_MS : this.current.total / 2;
            if (this.newsWaiting() && this.current.total - left >= enough) {
                left = Math.min(left, ALARM_FADE_MS);
                this.until = now + left;
            }
            this.jqAlarm.css('opacity', Math.max(0, Math.min(1, left / ALARM_FADE_MS)));
            if (left <= 0) {
                this.current = null;
                this.jqAlarm.hide();
                this.readyAt = now + ALARM_GAP_MS;
            }
            return;
        }
        if (this.queue.length === 0) {
            if (now >= this.readyAt) {
                this.readyAt = 0;
                this.stop();
            }
            return;
        }
        if (blocked) {
            this.readyAt = now + ALARM_DELAY_MS; // count the delay from when it closes
            return;
        }
        if (this.readyAt === 0) this.readyAt = now + ALARM_GAP_MS;
        if (now >= this.readyAt) {
            this.readyAt = 0;
            this.display(this.queue.shift(), now);
        }
    }

    display(a, now) {
        this.current = a;
        this.until = now + a.ms;
        this.jqTitle.text(a.title).toggle(a.title !== '');
        this.jqText.text(a.text);
        this.setIcon(a);
        this.jqAlarm.css({ opacity: 1, display: 'flex' });
    }

    setIcon(a) {
        let icon = a.icon;
        if (!icon) {
            const xy = KIND_ICONS[a.kind] || KIND_ICONS.quest;
            icon = Object.assign({ x: xy[0], y: xy[1] }, MENU_ICONS);
        }
        const k = ICON_SIZE / icon.size;
        this.jqIcon.css({
            'background-image': 'url("' + icon.url + '")',
            'background-position': -icon.x * k + 'px ' + -icon.y * k + 'px',
            'background-size': icon.sheetW * k + 'px ' + icon.sheetH * k + 'px'
        });
    }
}
