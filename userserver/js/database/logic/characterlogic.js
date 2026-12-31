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

// Character rules for DatabaseLogic: an account's character list, creating a
// character, and its gold and bank. Mixed into DatabaseLogic.prototype by
// ../databaselogic.js.

import { PLAYER_GOLD_MAX } from '../limits.js';
import { SPRITE_FIELDS } from '../storageformat.js';
import { lockUser, lockPlayer } from './locks.js';
import { keepIfLost, listingOf } from '../failedsaves.js';
import protocol from '../../net/protocol.js';
import { storedInt, clamp } from './values.js';

// How long a new character's name is held until its first save claims it for
// good: that save comes when the client enters the world, which it can do for
// as long as its login key is valid.
const PLAYER_NAME_LOCK_SECONDS = protocol.LIMITS.loginKeyTtlMs / 1000 + 60;

const text = (v) => (v === null || v === undefined ? '' : String(v));

export default class CharacterLogic {
    // True if playerName is in this account's saved player list.
    async userOwnsPlayer(username, playerName) {
        return (await this.getUserPlayerNames(username)).includes(playerName);
    }

    // Adds a character to the account's list (if it isn't there yet) -- a
    // read-then-write, so under the account's lock. Kept if it fails
    // (../failedsaves.js): the character would exist but could not be chosen.
    async createPlayerNameInUser(username, playerName) {
        const save = {
            logic: () => [['createPlayerNameInUser', username, playerName]],
            parts: [{
                name: listingOf(username, playerName),
                stored: () => [['addToListField', 'user', username, 'players', playerName]]
            }]
        };
        await keepIfLost([save], () => lockUser(username, async () => {
            const names = await this.getUserPlayerNames(username);
            if (names.includes(playerName)) return;
            await this.setUserPlayerNames(username, names.concat(playerName));
        }));
    }

    // The account's characters for the character list, in the account's order:
    // [{ name, map, exp, colors, sprites }, ...], all as text. One whose record
    // is missing or unreadable is left out (and logged).
    async loadPlayerSummaries(username) {
        const names = await this.getUserPlayerNames(username);
        const found = await Promise.all(names.map((name) => this.loadPlayerSummary(name)));
        return found.filter(Boolean);
    }

    async loadPlayerSummary(playerName) {
        let fields = null;
        let why = '';
        try {
            fields = await this.getPlayerSummaryFields(playerName);
        } catch (err) {
            why = ' (' + err + ')';
        }
        if (!fields) {
            console.info('loadPlayerSummary: no record for ' + playerName + why);
            return null;
        }
        const { name, map, exps, colors, sprites } = fields;
        return {
            name,
            map: text(map && map.mapIndex),
            exp: text(exps && exps.base),
            colors: (colors || []).map(text),
            sprites: SPRITE_FIELDS.filter((k) => sprites && k in sprites).map((k) => text(sprites[k]))
        };
    }

    // Holds a new character's name for its first save: false if it is taken, or
    // being created by somebody else right now. That save, several seconds and a
    // round trip to the gameserver later, is what claims it for good, so it is
    // held under a lock that expires by itself if the save never comes.
    async createPlayer(playerName) {
        if (await this.ExistsPlayerName(playerName)) return false;
        if (!(await this.reservePlayerNameLock(playerName, PLAYER_NAME_LOCK_SECONDS))) return false;
        this.playerNames.add(playerName);
        return true;
    }

    ExistsPlayerName(name) {
        return this.playerNames.isTaken(name);
    }

    // The character's record for the gameserver, with its gold as numbers and any
    // credit staged by addPlayerGoldOffline() added. credits: told how much
    // (world/loadcredits.js). If it can't be added it waits for the next load.
    loadPlayerInfo(username, playerName, credits) {
        return lockPlayer(playerName, async () => {
            const { goldOffline, ...data } = await this.readPlayerInfo(username, playerName);
            const credit = storedInt(goldOffline) || 0;
            const current = storedInt(data.gold);
            data.gold = clamp(parseInt(data.gold, 10) || 0, PLAYER_GOLD_MAX);
            data.bankGold = parseInt(data.bankGold, 10) || 0;
            if (credit === 0) return data;
            try {
                if (current === null) throw new Error('its gold is not a whole number');
                const total = clamp(current + credit, PLAYER_GOLD_MAX);
                // What doesn't fit stays staged, for a load with room for it.
                const added = total - current;
                if (added <= 0) return data;
                await this.moveOfflineGold(playerName, total, added);
                credits?.addedGold(added);
                data.gold = total;
            } catch (err) {
                console.warn('loadPlayerInfo: offline gold of ' + playerName + ' not added: ' + err);
            }
            return data;
        });
    }

    // A whole character save from a gameserver: data is [account, player, quests,
    // achievements, inventory, bank, equipment] from WU_SAVE_PLAYER_DATA (its
    // shape already checked).
    //
    // Everything is written in one batch, so a save is stored completely or not
    // at all. Under both the account's and the character's lock, since it writes
    // gems and gold. One that fails is kept (../failedsaves.js).
    async savePlayer(username, playerName, data) {
        const write = () => lockUser(username, () =>
            lockPlayer(playerName, async () => {
                // The shared bank if the account has one, else this character's
                // own (see loadUserBank()). Not known: write nothing, rather than
                // the wrong one.
                const sharedBank = await this.readAccountBank(username);
                await this.writePlayerSave(username, playerName, data, sharedBank !== null);
            })
        );
        await keepIfLost([this.playerSaveToKeep(username, playerName, data)], write);
    }

    // Adds golddiff (a number or numeric string) to the player's gold of
    // `type` (0 = carried, default; 1 = bank), kept within [0,
    // PLAYER_GOLD_MAX] -- read, add and write back under the player's lock,
    // so two changes at once can't lose one.
    async modifyGold(playerName, golddiff, type = 0) {
        const diff = parseInt(golddiff, 10);
        if (!Number.isInteger(diff)) throw new Error('modifyGold: not a whole number: ' + golddiff);
        await lockPlayer(playerName, async () => {
            const current = storedInt(await this.readPlayerGold(playerName, type));
            if (current === null)
                throw new Error('modifyGold: gold_' + type + ' of ' + playerName + ' is not a whole number');
            const total = clamp(current + diff, PLAYER_GOLD_MAX);
            await this.writePlayerGold(playerName, type, total);
            console.info('modifyGold: ' + playerName + ' gold_' + type + ' ' + diff + ' -> ' + total);
        });
    }

    // BANK -- account-level (the shared bank, one for every character on the
    // account) for accounts migrateBankToUser() (redis/migrations/bank.js)
    // was able to merge. An account whose characters' combined bank items
    // didn't fit in one shared bank was left unmerged: each character keeps
    // its own bank, so `playerName` is needed too. [] for a brand-new account.
    // A database error rejects (the login is then abandoned rather than falling
    // back to a character bank that may be stale or empty).
    async loadUserBank(username, playerName) {
        return (await this.readAccountBank(username)) ?? this.readCharacterBank(playerName);
    }

    // The gold in the account's bank, shared by its characters.
    async loadBankGold(username) {
        return parseInt(await this.readBankGold(username), 10) || 0;
    }
}
