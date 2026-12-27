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

// Gold and gems given while an account was away wait in its record ("goldoffline",
// "gemsoffline") until a character load adds them. What a load added is in the
// copy it sends to the gameserver, but the player may enter with an older one: a
// second login loads the character again while the key of the first is still
// good. That copy's saves then write the old gold and gems back.
//
// So each load notes here what it added, until the gameserver has taken its copy
// (the older key is void from then on). If the account turns up in game before
// that, what was added goes back to wait for the next load.

import { DBLogic } from '../core/context.js';
import { inBackground } from '../core/background.js';
import protocol from '../net/protocol.js';

// No older key is good for longer than this.
const KEEP_MS = protocol.LIMITS.loginKeyTtlMs + 10 * 1000;

const loads = new Map(); // username -> Set of LoadCredits

class LoadCredits {
    constructor(username, playerName) {
        this.username = username;
        this.playerName = playerName;
        this.gold = 0;
        this.gems = 0;
        this.enteredAs = null; // the character in game with an older copy
    }

    // The database calls of the load report what they added, possibly after the
    // player has entered.
    addedGold(amount) {
        this.gold += amount;
        if (this.enteredAs) this.giveBack();
    }

    addedGems(amount) {
        this.gems += amount;
        if (this.enteredAs) this.giveBack();
    }

    giveBack() {
        const { username, playerName, gold, gems } = this;
        this.gold = this.gems = 0;
        // Another character's gold is not written by the one in game.
        if (gold !== 0 && playerName === this.enteredAs)
            inBackground(DBLogic.addPlayerGoldOffline(playerName, gold), 'offline gold back to ' + playerName);
        if (gems !== 0)
            inBackground(DBLogic.addUserGemsOffline(username, gems), 'offline gems back to ' + username);
    }
}

function forget(credits) {
    const set = loads.get(credits.username);
    if (set && set.delete(credits) && set.size === 0) loads.delete(credits.username);
}

// A load of the account's data starts: hand the result to loadPlayerUserInfo()
// and loadPlayerInfo().
export function trackLoad(username, playerName) {
    const credits = new LoadCredits(username, playerName);
    if (!loads.has(username)) loads.set(username, new Set());
    loads.get(username).add(credits);
    setTimeout(forget, KEEP_MS, credits).unref();
    return credits;
}

// The gameserver has the newest copy: it holds everything added so far.
export function loadTaken(username) {
    loads.delete(username);
}

// The account is in game, with a copy from before the loads still noted here.
export function enteredWithOlderCopy(username, playerName) {
    for (const credits of loads.get(username) || []) {
        credits.enteredAs = playerName;
        credits.giveBack();
    }
    loads.delete(username);
}
