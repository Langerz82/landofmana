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

// Per-address and per-account limits for logins, account/guest creation and
// password resets. In memory only -- a restart clears them, which is fine
// for cooldowns.

import { MainConfig } from '../core/context.js';

// Forgot-password window: last request time per username and recent request
// times per IP address, so one account can't be reset over and over and one
// address can't reset many accounts (handleForgotPassword). In memory only --
// a restart clears it, which is fine for a cooldown.
export const resetByName = new Map();
export const resetByIp = new Map();
// Usernames whose reset e-mail is being sent right now.
export const resetInProgress = new Set();
export const RESET_IP_LIMIT = 5;
export const RESET_IP_WINDOW_MS = 60 * 60 * 1000;

// PLAY AS GUEST: guest usernames are "guest" + 8 lowercase letters/digits,
// made up by the client (handleCreateGuest). New guest accounts are limited
// per IP address (MainConfig.max_guests_per_ip_per_hour, default 5) so a
// script can't fill the database with them. In memory only, like the other
// limits in this file.
export const GUEST_NAME_RE = /^guest[a-z0-9]{8}$/;
const GUEST_WINDOW_MS = 60 * 60 * 1000;
const guestsByIp = new Map(); // ip -> [creation times]

function guestLimit() {
    const v =
        typeof MainConfig !== 'undefined' && MainConfig
            ? MainConfig.max_guests_per_ip_per_hour
            : undefined;
    return typeof v === 'number' ? v : 5;
}

// True (and the creation counted) if this IP may make another guest account now.
export function allowGuestFrom(ip) {
    const now = Date.now();
    const times = (guestsByIp.get(ip) || []).filter(
        (t) => now - t < GUEST_WINDOW_MS
    );
    if (times.length >= guestLimit()) {
        guestsByIp.set(ip, times);
        return false;
    }
    times.push(now);
    guestsByIp.set(ip, times);
    return true;
}

// FIX: password attempts were only limited per connection
// (this.passwordTries), so a script could simply reconnect to reset the
// counter and guess forever. Failed logins are now also counted per
// (IP address, username) pair across connections; after LOGIN_FAIL_LIMIT
// failures within LOGIN_FAIL_WINDOW_MS that pair is refused until the window
// expires. Keyed on the pair (not the username alone) so a third party
// can't lock a real player out of their own account.
const LOGIN_FAIL_LIMIT = 10;
const LOGIN_FAIL_WINDOW_MS = 15 * 60 * 1000;
export const loginFailures = new Map(); // "ip|username" -> { count, first }

export function loginKey(user) {
    const sock = user.connection && user.connection._connection;
    return (sock && sock.remoteAddress ? sock.remoteAddress : '') + '|' + user.name;
}

export function isLoginBlocked(key) {
    const rec = loginFailures.get(key);
    if (!rec) return false;
    if (Date.now() - rec.first > LOGIN_FAIL_WINDOW_MS) {
        loginFailures.delete(key);
        return false;
    }
    return rec.count >= LOGIN_FAIL_LIMIT;
}

// Failures per username from ANY address (see isAccountUnderAttack). Higher
// than LOGIN_FAIL_LIMIT, so it only trips when guesses come from several
// addresses.
const ACCOUNT_FAIL_LIMIT = 20;
const accountFailures = new Map(); // username -> { count, first }

export function isAccountUnderAttack(name) {
    const rec = accountFailures.get(name);
    if (!rec) return false;
    if (Date.now() - rec.first > LOGIN_FAIL_WINDOW_MS) {
        accountFailures.delete(name);
        return false;
    }
    return rec.count >= ACCOUNT_FAIL_LIMIT;
}

function recordAccountFailure(name, now) {
    if (!name) return;
    const rec = accountFailures.get(name);
    if (!rec || now - rec.first > LOGIN_FAIL_WINDOW_MS) {
        accountFailures.set(name, { count: 1, first: now });
    } else {
        rec.count++;
    }
}

export function recordLoginFailure(key) {
    const now = Date.now();
    // key is loginKey(): "<ip>|<username>" (usernames can't contain '|').
    recordAccountFailure(key.slice(key.lastIndexOf('|') + 1), now);
    const rec = loginFailures.get(key);
    if (!rec || now - rec.first > LOGIN_FAIL_WINDOW_MS) {
        loginFailures.set(key, { count: 1, first: now });
    } else {
        rec.count++;
    }
}

// Drop expired entries so the map can't grow without bound.
setInterval(() => {
    const now = Date.now();
    for (const [key, rec] of loginFailures) {
        if (now - rec.first > LOGIN_FAIL_WINDOW_MS) loginFailures.delete(key);
    }
    for (const [name, rec] of accountFailures) {
        if (now - rec.first > LOGIN_FAIL_WINDOW_MS) accountFailures.delete(name);
    }
    for (const [ip, times] of guestsByIp) {
        if (!times.some((t) => now - t < GUEST_WINDOW_MS)) guestsByIp.delete(ip);
    }
    for (const [ip, times] of accountsByIp) {
        if (!times.some((t) => now - t < GUEST_WINDOW_MS)) accountsByIp.delete(ip);
    }
    // FIX: the forgot-password maps were never pruned.
    for (const [ip, times] of resetByIp) {
        if (!times.some((t) => now - t < RESET_IP_WINDOW_MS)) resetByIp.delete(ip);
    }
    const resetCooldownMs =
        ((MainConfig && typeof MainConfig.password_reset_cooldown_minutes === 'number'
            ? MainConfig.password_reset_cooldown_minutes
            : 15) * 60 * 1000);
    for (const [name, last] of resetByName) {
        if (now - last >= resetCooldownMs) resetByName.delete(name);
    }
}, 5 * 60 * 1000).unref();

// SECURITY: full accounts had no per-address limit (guests did). Each new
// account is a bcrypt hash (deliberately slow, on this single process) and
// 2,000 free gems, so a script could farm gems or load the CPU just by
// reconnecting. "max_accounts_per_ip_per_hour" in config.json, default 5.
const accountsByIp = new Map(); // ip -> [creation times]
// Takes a place for one new account from this address: the place, or null if
// the limit is reached. FIX: accounts used to be counted only once they
// existed, so any number of sign-ups sent together all passed. A sign-up that
// fails gives its place back (releaseAccountPlace), so retrying taken names
// does not use up the allowance.
export function takeAccountPlace(ip) {
    const v =
        typeof MainConfig !== 'undefined' && MainConfig
            ? MainConfig.max_accounts_per_ip_per_hour
            : undefined;
    const limit = typeof v === 'number' ? v : 5;
    const now = Date.now();
    const times = (accountsByIp.get(ip) || []).filter(
        (t) => now - t < GUEST_WINDOW_MS
    );
    accountsByIp.set(ip, times);
    if (times.length >= limit) return null;
    times.push(now);
    return { ip, time: now };
}
export function releaseAccountPlace(place) {
    const times = place && accountsByIp.get(place.ip);
    const i = times ? times.indexOf(place.time) : -1;
    if (i >= 0) times.splice(i, 1);
}

// FIX: nothing limited how many characters one account could create.
// Matches format.js's maxPlayersPerUser (CU_LOGIN_PLAYER's index bound).
export const MAX_PLAYERS_PER_USER = 20;
