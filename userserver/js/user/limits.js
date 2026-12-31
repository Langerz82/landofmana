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
// password resets (shared/server/attemptlimit.js). "Per address" is per
// addressGroup(): one IPv6 network counts as one address, or anyone at home would
// have as many as they like.

import AttemptLimit from '../../shared/server/attemptlimit.js';
import { addressGroup } from '../../shared/server/ws/connectionlimit.js';
import { MainConfig } from '../core/context.js';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

// Forgot-password window (handleForgotPassword): requests from one address, so it
// can't reset many accounts, and the last e-mail sent for each username, so one
// account can't be reset over and over.
export const resets = new AttemptLimit(5, HOUR_MS, addressGroup);
export const resetByName = new Map();
// Usernames whose reset e-mail is being sent right now.
export const resetInProgress = new Set();

setInterval(() => {
    const cooldownMs = MainConfig.password_reset_cooldown_minutes * MINUTE_MS;
    for (const [name, last] of resetByName) {
        if (Date.now() - last >= cooldownMs) resetByName.delete(name);
    }
}, 5 * MINUTE_MS).unref();

// PLAY AS GUEST: guest usernames are "guest" + 8 lowercase letters/digits,
// made up by the client (handleCreateGuest). New guest accounts are limited
// per address so a script can't fill the database with them.
export const GUEST_NAME_RE = /^guest[a-z0-9]{8}$/;
export const newGuests = new AttemptLimit(() => MainConfig.max_guests_per_ip_per_hour, HOUR_MS, addressGroup);

// SECURITY: each new account is a bcrypt hash (deliberately slow, on this
// single process) and 2,000 free gems, so a script could farm gems or load the
// CPU just by reconnecting. A place is taken before the account exists, or any
// number of sign-ups sent together would all pass. A sign-up that fails gives it
// back, so retrying taken names does not use up the allowance.
export const newAccounts = new AttemptLimit(() => MainConfig.max_accounts_per_ip_per_hour, HOUR_MS, addressGroup);

// Gem shop requests (app/shoproutes.js): each one is a call to PayPal, and says
// whether an account name exists.
export const shopRequests = new AttemptLimit(30, 10 * MINUTE_MS, addressGroup);

// SECURITY: failed logins, counted across connections, so reconnecting doesn't
// start the count again:
const FAILURES_MS = 15 * MINUTE_MS;
//   - per (address, username): refused after this many. Keyed on the pair, not the
//     username alone, so a third party can't lock a player out of their own account.
const pairFailures = new AttemptLimit(10, FAILURES_MS);
//   - per username, from ANY address. Higher, so it only trips when guesses come from
//     several addresses.
const accountFailures = new AttemptLimit(20, FAILURES_MS);
//   - per address, to ANY account: or one address could try a common password on every
//     name it can think of, each try a slow bcrypt check. Well above what people
//     sharing an address mistype between them.
const addressFailures = new AttemptLimit(50, FAILURES_MS, addressGroup);

const pairOf = (address, name) => addressGroup(address) + '|' + name;

export const isLoginBlocked = (address, name) => pairFailures.isReached(pairOf(address, name));
export const isAccountUnderAttack = (name) => accountFailures.isReached(name);
export const isAddressGuessing = (address) => addressFailures.isReached(address);

export function recordLoginFailure(address, name) {
    pairFailures.add(pairOf(address, name));
    accountFailures.add(name);
    addressFailures.add(address);
}

// A login that worked, or a new password on its way.
export const clearLoginFailures = (address, name) => pairFailures.clear(pairOf(address, name));

// Matches format.js's maxPlayersPerUser (CU_LOGIN_PLAYER's index bound).
export const MAX_PLAYERS_PER_USER = 20;
