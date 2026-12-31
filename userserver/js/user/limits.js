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
// for cooldowns. "Per address" is per addressGroup(): one IPv6 network counts as
// one address, or anyone at home would have as many as they like.

import { MainConfig } from '../core/context.js';
import { addressGroup } from '../../shared/server/ws/connectionlimit.js';

// Forgot-password window: last request time per username and recent request
// times per IP address, so one account can't be reset over and over and one
// address can't reset many accounts (handleForgotPassword). In memory only --
// a restart clears it, which is fine for a cooldown.
export const resetByName = new Map();
const resetByIp = new Map();
// Usernames whose reset e-mail is being sent right now.
export const resetInProgress = new Set();
const RESET_IP_LIMIT = 5;
const RESET_IP_WINDOW_MS = 60 * 60 * 1000;

// True (and the request counted) if this address may ask for another reset now.
export function allowResetFrom(address) {
    const ip = addressGroup(address);
    const now = Date.now();
    const times = (resetByIp.get(ip) || []).filter((t) => now - t < RESET_IP_WINDOW_MS);
    resetByIp.set(ip, times);
    if (times.length >= RESET_IP_LIMIT) return false;
    times.push(now);
    return true;
}

// PLAY AS GUEST: guest usernames are "guest" + 8 lowercase letters/digits,
// made up by the client (handleCreateGuest). New guest accounts are limited
// per IP address (MainConfig.max_guests_per_ip_per_hour) so a
// script can't fill the database with them. In memory only, like the other
// limits in this file.
export const GUEST_NAME_RE = /^guest[a-z0-9]{8}$/;
const GUEST_WINDOW_MS = 60 * 60 * 1000;
const guestsByIp = new Map(); // ip -> [creation times]

// True (and the creation counted) if this IP may make another guest account now.
export function allowGuestFrom(address) {
    const ip = addressGroup(address);
    const now = Date.now();
    const times = (guestsByIp.get(ip) || []).filter(
        (t) => now - t < GUEST_WINDOW_MS
    );
    if (times.length >= MainConfig.max_guests_per_ip_per_hour) {
        guestsByIp.set(ip, times);
        return false;
    }
    times.push(now);
    guestsByIp.set(ip, times);
    return true;
}

// SECURITY: failed logins are counted per (IP address, username) pair, also
// across connections, so reconnecting doesn't start the count again. After
// LOGIN_FAIL_LIMIT failures within LOGIN_FAIL_WINDOW_MS that pair is refused
// until the window expires. Keyed on the pair (not the username alone) so a
// third party can't lock a real player out of their own account.
const LOGIN_FAIL_LIMIT = 10;
const LOGIN_FAIL_WINDOW_MS = 15 * 60 * 1000;
export const loginFailures = new Map(); // "ip|username" -> { count, first }

export function loginKey(user) {
    const sock = user.connection && user.connection._connection;
    return addressGroup(sock && sock.remoteAddress) + '|' + user.name;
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

// Failures per address, to ANY account (see isAddressGuessing): or one address could
// try a common password on every name it can think of, each try a slow bcrypt check.
// Well above what people sharing an address mistype between them.
const ADDRESS_FAIL_LIMIT = 50;
const addressFailures = new Map(); // address group -> { count, first }

export function isAddressGuessing(address) {
    const rec = addressFailures.get(addressGroup(address));
    return !!rec && Date.now() - rec.first <= LOGIN_FAIL_WINDOW_MS && rec.count >= ADDRESS_FAIL_LIMIT;
}

function countFailure(failures, key, now) {
    if (!key) return;
    const rec = failures.get(key);
    if (!rec || now - rec.first > LOGIN_FAIL_WINDOW_MS) {
        failures.set(key, { count: 1, first: now });
    } else {
        rec.count++;
    }
}

export function recordLoginFailure(key) {
    const now = Date.now();
    // key is loginKey(): "<ip>|<username>" (usernames can't contain '|').
    const bar = key.lastIndexOf('|');
    countFailure(accountFailures, key.slice(bar + 1), now);
    countFailure(addressFailures, key.slice(0, bar), now);
    countFailure(loginFailures, key, now);
}

// Gem shop requests (app/shoproutes.js): each one is a call to PayPal, and says
// whether an account name exists.
const SHOP_LIMIT = 30;
const SHOP_WINDOW_MS = 10 * 60 * 1000;
const shopByIp = new Map(); // ip -> [request times]

// True (and the request counted) if this IP may make another one now.
export function allowShopRequestFrom(address) {
    const ip = addressGroup(address);
    const now = Date.now();
    const times = (shopByIp.get(ip) || []).filter((t) => now - t < SHOP_WINDOW_MS);
    shopByIp.set(ip, times);
    if (times.length >= SHOP_LIMIT) return false;
    times.push(now);
    return true;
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
    for (const [ip, rec] of addressFailures) {
        if (now - rec.first > LOGIN_FAIL_WINDOW_MS) addressFailures.delete(ip);
    }
    for (const [ip, times] of guestsByIp) {
        if (!times.some((t) => now - t < GUEST_WINDOW_MS)) guestsByIp.delete(ip);
    }
    for (const [ip, times] of accountsByIp) {
        if (!times.some((t) => now - t < GUEST_WINDOW_MS)) accountsByIp.delete(ip);
    }
    for (const [ip, times] of resetByIp) {
        if (!times.some((t) => now - t < RESET_IP_WINDOW_MS)) resetByIp.delete(ip);
    }
    for (const [ip, times] of shopByIp) {
        if (!times.some((t) => now - t < SHOP_WINDOW_MS)) shopByIp.delete(ip);
    }
    const resetCooldownMs = MainConfig.password_reset_cooldown_minutes * 60 * 1000;
    for (const [name, last] of resetByName) {
        if (now - last >= resetCooldownMs) resetByName.delete(name);
    }
}, 5 * 60 * 1000).unref();

// SECURITY: each new account is a bcrypt hash (deliberately slow, on this
// single process) and 2,000 free gems, so a script could farm gems or load the
// CPU just by reconnecting. "max_accounts_per_ip_per_hour" in config.json.
const accountsByIp = new Map(); // ip -> [creation times]
// Takes a place for one new account from this address: the place, or null if
// the limit is reached. Taken before the account exists, or any number of
// sign-ups sent together would all pass. A sign-up that fails gives its place
// back (releaseAccountPlace), so retrying taken names does not use up the
// allowance.
export function takeAccountPlace(address) {
    const ip = addressGroup(address);
    const now = Date.now();
    const times = (accountsByIp.get(ip) || []).filter(
        (t) => now - t < GUEST_WINDOW_MS
    );
    accountsByIp.set(ip, times);
    if (times.length >= MainConfig.max_accounts_per_ip_per_hour) return null;
    times.push(now);
    return { ip, time: now };
}
export function releaseAccountPlace(place) {
    const times = place && accountsByIp.get(place.ip);
    const i = times ? times.indexOf(place.time) : -1;
    if (i >= 0) times.splice(i, 1);
}

// Matches format.js's maxPlayersPerUser (CU_LOGIN_PLAYER's index bound).
export const MAX_PLAYERS_PER_USER = 20;
