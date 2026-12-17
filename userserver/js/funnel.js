// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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

// Drop-off counters: how far new players get, so you can see which step
// loses the most of them. Read them with the "funnel" console command
// (console/commands.js).
//
// Counted per day, on the user server only (no gameserver or client change):
//   visit      different visitors that opened the game (a connection to this
//              server; the address is kept only as a salted hash, for 2 days)
// and for each account made since this was added, once each, on the day the
// ACCOUNT was made (so a day's row follows that day's new players):
//   account    accounts made (account_guest / account_reg split them)
//   character  made a first character
//   enter      entered the world
//   kill       killed a first monster (the kill counter in its saves)
//   level2     reached level 2 (from its saves)
//   saved      a guest account saved as a real account (SAVE ACCOUNT)
//   day1       entered the world again the day after the account was made
//   returned   entered the world again on any later day (within 60 days)
// Accounts made before this was added are not counted.
//
// Every function here is fire-and-forget: a database error is logged and
// never reaches the game code that called it.

import crypto from 'crypto';
import { DBLogic, MainConfig } from './context.js';

export const FUNNEL_STEPS = [
    'visit', 'account', 'character', 'enter', 'kill', 'level2', 'saved', 'day1', 'returned'
];

const DAY_MS = 24 * 60 * 60 * 1000;
// An account's record (and so its "returned") is kept this long.
const ACCOUNT_KEEP_MS = 60 * DAY_MS;
// A day's visitor hashes are only needed to count each visitor once that day.
const VISITORS_KEEP_MS = 2 * DAY_MS;
// The kill counter's achievement (gameserver/data/achievements.json entry 0,
// type 1 = kill monsters).
const KILL_ACHIEVEMENT_INDEX = 0;

const logError = (what) => (err) => {
    if (err) console.error('funnel ' + what + ': ' + (err.message || JSON.stringify(err)));
};

// "2026-12-18": the server's own calendar day.
export function funnelDay(date = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + p(date.getMonth() + 1) + '-' + p(date.getDate());
}

// Whole days from day a to day b ("2026-12-18" strings).
function daysBetween(a, b) {
    const ms = (d) => {
        const [y, m, dd] = d.split('-').map(Number);
        return Date.UTC(y, m - 1, dd);
    };
    return Math.round((ms(b) - ms(a)) / DAY_MS);
}

function safely(what, fn) {
    if (!DBLogic) return;
    try {
        fn();
    } catch (err) {
        logError(what)(err);
    }
}

// Someone opened the game (connected to this server) from address `ip`.
export function funnelVisit(ip) {
    safely('visit', () => {
        if (!ip) return;
        const day = funnelDay();
        // Salted with a server secret, so the stored value can't be turned back
        // into the address by trying every address.
        const secret = (MainConfig && (MainConfig.user_password || MainConfig.world_key)) || '';
        const id = crypto.createHash('sha256').update(secret + '|' + day + '|' + ip).digest('hex').slice(0, 20);
        DBLogic.funnelAddVisitor(day, id, VISITORS_KEEP_MS, (err, first) => {
            if (err) return logError('visit')(err);
            if (first) DBLogic.funnelCount(day, ['visit']);
        });
    });
}

// A new account was made (guest or not).
export function funnelNewAccount(username, isGuest) {
    safely('account', () => {
        const day = funnelDay();
        DBLogic.funnelSetAccountStep(username, 'day', day, ACCOUNT_KEEP_MS, (err, isNew) => {
            if (err) return logError('account')(err);
            if (isNew) DBLogic.funnelCount(day, ['account', isGuest ? 'account_guest' : 'account_reg']);
        });
    });
}

// The account reached `step`: counted once, on the day the account was made.
// then(dayMade, today) runs after, for an account this counts.
function funnelStep(username, step, then) {
    safely(step, () => {
        DBLogic.funnelAccountStep(username, step, (err, dayMade, reached) => {
            if (err) return logError(step)(err);
            if (!dayMade) return; // made before the counters existed
            const today = funnelDay();
            const next = () => {
                if (then) then(dayMade, today);
            };
            if (reached) return next();
            DBLogic.funnelSetAccountStep(username, step, today, ACCOUNT_KEEP_MS, (err2, isNew) => {
                if (err2) return logError(step)(err2);
                if (isNew) DBLogic.funnelCount(dayMade, [step]);
                next();
            });
        });
    });
}

// A first character was made.
export function funnelCharacter(username) {
    funnelStep(username, 'character');
}

// A character of the account entered the world (gameserver WU_PLAYER_LOGGED_IN).
export function funnelEnterWorld(username) {
    funnelStep(username, 'enter', (dayMade, today) => {
        const later = daysBetween(dayMade, today);
        if (later === 1) funnelStep(username, 'day1');
        if (later >= 1) funnelStep(username, 'returned');
    });
}

// A character save (gameserver WU_SAVE_PLAYER_DATA): its level and its
// achievements list ([{ index, rank, count }, ...]).
export function funnelSave(username, level, achievements) {
    safely('save', () => {
        let killed = false;
        if (Array.isArray(achievements)) {
            const a = achievements.find((x) => x && Number(x.index) === KILL_ACHIEVEMENT_INDEX);
            killed = !!a && (Number(a.count) > 0 || Number(a.rank) > 0);
        }
        if (level >= 2) killed = true; // level 2 takes kills (also if the counter is missing)
        if (killed) funnelStep(username, 'kill');
        if (level >= 2) funnelStep(username, 'level2');
    });
}

// SAVE ACCOUNT on a guest account: the account was renamed oldName -> newName.
export function funnelGuestSaved(oldName, newName) {
    safely('saved', () => {
        // Fails harmlessly for a guest made before the counters existed (no record).
        DBLogic.funnelRenameAccount(oldName, newName, () => funnelStep(newName, 'saved'));
    });
}

// The last `days` days (today first) as console lines; callback(lines).
export function funnelReport(days, callback) {
    if (!DBLogic) return callback(['funnel: database not ready yet.']);
    const list = [];
    const d = new Date();
    for (let i = 0; i < days; ++i) {
        list.push(funnelDay(d));
        d.setDate(d.getDate() - 1);
    }
    DBLogic.funnelReadDays(list, (err, records) => {
        if (err) return callback(['funnel: could not read the counters: ' + (err.message || err)]);
        const cols = ['visit', 'account', 'character', 'enter', 'kill', 'level2', 'saved', 'day1', 'returned'];
        const heads = ['visit', 'acct', 'char', 'enter', 'kill', 'lvl2', 'saved', 'day1', 'back'];
        const w = 7;
        const pad = (v) => String(v).padStart(w);
        const lines = [
            'Drop-off counters, last ' + days + ' days (server time). "visit" counts visitors that day;',
            'the other columns count the accounts MADE that day and how far they have got so far.',
            'acct = guest+registered.  back = came back on any later day.',
            '',
            'day       ' + heads.map(pad).join('') + '   guest/reg'
        ];
        const total = {};
        records.forEach((r, i) => {
            r = r || {};
            const n = (k) => parseInt(r[k], 10) || 0;
            for (const k of cols.concat(['account_guest', 'account_reg'])) total[k] = (total[k] || 0) + n(k);
            lines.push(list[i] + '' + cols.map((k) => pad(n(k))).join('') + '   ' + n('account_guest') + '/' + n('account_reg'));
        });
        lines.push('total     ' + cols.map((k) => pad(total[k])).join('') + '   ' + total.account_guest + '/' + total.account_reg);
        const pct = (k) => (total.account > 0 ? Math.round((100 * total[k]) / total.account) + '%' : '-');
        lines.push(
            '% of acct'.padEnd(10 + w) + cols.slice(1).map((k) => pad(pct(k))).join('')
        );
        if (total.visit > 0) {
            lines.push('accounts per visitor: ' + Math.round((100 * total.account) / total.visit) + '%');
        }
        lines.push('(day1/back for the newest days are still filling in.)');
        callback(lines);
    });
}
