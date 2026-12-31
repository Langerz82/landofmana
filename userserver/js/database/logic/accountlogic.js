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

// Account rules for DatabaseLogic: registering, saving a guest account,
// deleting an account, passwords, and an account's gems and notices. Mixed into
// DatabaseLogic.prototype by ../databaselogic.js.
//
// Nothing here knows about connections: what the client is told, and who is
// logged in, is up to user/*.js.

import { ACCOUNT_IPS_MAX, GEMS_MAX, NEW_ACCOUNT_GEMS } from '../limits.js';
import { inBackground } from '../../core/background.js';
import { lockUser, lockTokens } from './locks.js';
import { dropFailedSaves, listingOf } from '../failedsaves.js';
import { storedInt, clamp } from './values.js';

// An account's stored notices text -> the list (anything unreadable counts
// as no notices).
const readNoticeList = (raw) => {
    try {
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
};

// What failed_saves.log can hold for an account and its characters.
const failedSavesOf = (username, playerNames = []) => [
    'account ' + username,
    'gems for ' + username,
    ...playerNames.flatMap((name) => [
        'character ' + name, 'gold for ' + name, listingOf(username, name)
    ])
];

export default class AccountLogic {
    // Whether an account name is taken, whatever its case.
    ExistsUsername(name) {
        return this.usernames.isTaken(name);
    }

    // Registers { name, hash (bcrypt), email, isGuest, ip }: false if the name
    // is taken. If the record can't be saved, the name is freed again.
    //
    // reserveUsername() is what decides between two registrations of the same
    // name at once (one atomic step); ExistsUsername() before it also finds
    // names that differ only in case.
    async createAccount({ name, hash, email, isGuest, ip }) {
        if (await this.ExistsUsername(name)) return false;
        if (!(await this.reserveUsername(name))) return false;
        this.usernames.add(name);
        const account = {
            hash,
            email: email || '',
            isGuest,
            lastLoginTime: Date.now(),
            // Guests get the free gems when the account is saved (upgradeGuest()),
            // so clicking PLAY AS GUEST over and over can't farm them.
            gems: isGuest ? 0 : NEW_ACCOUNT_GEMS,
            looks: '', // the gameserver gives every account the starter looks
            ipAddresses: [ip]
        };
        try {
            // (locked: it writes gems)
            await lockUser(name, () => this.writeNewUser(name, account));
        } catch (err) {
            await Promise.allSettled([this.deleteUserRecord(name), this.unreserveUsername(name)]);
            throw err;
        }
        return true;
    }

    // SAVE ACCOUNT on a guest account: renames it from oldName to newName, gives
    // it the new password hash and e-mail, clears the guest flag, and adds the
    // gems a guest account doesn't start with. Everything the account owns (its
    // characters, bank, gems, looks) lives in the one record that is renamed.
    // False if newName is taken; the names are claimed as in createAccount().
    async upgradeGuest(oldName, newName, hash, email) {
        if (await this.ExistsUsername(newName)) return false;
        if (!(await this.reserveUsername(newName))) return false;
        this.usernames.add(newName);
        // All at once: renamed without the rest, the account would be under a name
        // its player was told they didn't get, with the guest's password.
        const fields = { username: newName, hash, salt: '', email: email || '', guest: 0 };
        let renamed = false;
        try {
            renamed = await this.renameUserRecord(oldName, newName, fields);
        } finally {
            if (!renamed) inBackground(this.unreserveUsername(newName), 'upgradeGuest - unreserve ' + newName);
        }
        if (!renamed) throw new Error('could not rename ' + oldName + ' to ' + newName);
        dropFailedSaves(failedSavesOf(oldName), 'the account is called ' + newName + ' now.');
        inBackground(this.unreserveUsername(oldName), 'upgradeGuest - unreserve ' + oldName);
        inBackground(this.relinkCrazyGames(newName), 'upgradeGuest - CrazyGames link of ' + newName);
        inBackground(
            this.keepGemsIfLost(newName, NEW_ACCOUNT_GEMS, () => this.modifyGems(newName, NEW_ACCOUNT_GEMS)),
            'upgradeGuest - gems of ' + newName
        );
        return true;
    }

    // The account's record for a login, or null if there is no such account.
    async loadAccount(username) {
        if (!(await this.ExistsUsername(username))) return null;
        const account = await this.loadUserInfo(username);
        if (account === null) throw new Error('no record for the account ' + username);
        return account;
    }

    // What a login needs to know of a loaded account record.
    profileOf(account) {
        return {
            // Shown in the settings window.
            email: account.email ? String(account.email) : '',
            // One-time notices (e.g. a rename by the name cleanup, see
            // redis/migrations/names.js), shown after this login, then cleared.
            notices: readNoticeList(account.notices).map(String),
            // Not limited by a world's player cap.
            isAdmin: String(account.admin) === '1',
            // PLAY AS GUEST -- the clients show SAVE ACCOUNT for it.
            isGuest: String(account.guest) === '1',
            // ("gemsoffline" credits are added when a character is loaded:
            // loadPlayerUserInfo().)
            gems: account.gems ? clamp(parseInt(account.gems, 10) || 0, GEMS_MAX) : NEW_ACCOUNT_GEMS,
            // As stored: a base64 bit string. The gameserver adds the starter looks.
            looks: account.looks_b64 || ''
        };
    }

    // knownIps: the addresses already on the account's record, the latest last.
    // Only the last ACCOUNT_IPS_MAX are kept.
    async recordLogin(username, ip, knownIps) {
        const writes = [this.setUserLastLoginTime(username, Date.now())];
        if (knownIps.at(-1) !== ip || knownIps.length > ACCOUNT_IPS_MAX) {
            const ips = [...knownIps.filter((known) => known !== ip), ip].slice(-ACCOUNT_IPS_MAX);
            writes.push(this.setUserIpAddresses(username, ips));
        }
        await Promise.all(writes);
    }

    // Deletes the account and its characters: all of it, or nothing if the
    // database refuses. The remember-me tokens go too: they would outlive it, and
    // let a remembered device into the next account of that name. Under the
    // account's token lock, so that one being made right now goes as well.
    async deleteAccount(username, playerNames) {
        await lockTokens(username, async () => {
            const { cgUserId, tokenHashes } = await this.loadAccountLinks(username);
            await this.removeAccountRecords(username, playerNames, cgUserId, tokenHashes);
        });
        dropFailedSaves(failedSavesOf(username, playerNames), 'deleted.');
    }

    // A new password: a pending forgot-password reset no longer applies, and
    // remembered devices must log in again. alsoClear: more fields to drop.
    async changePassword(username, hash, alsoClear = []) {
        await Promise.all([
            this.savePassword(username, hash),
            this.clearUserFields(username, ['resetHash', 'resetExpires', ...alsoClear]),
            this.revokeLoginTokens(username)
        ]);
    }

    // The account's stored e-mail ('' if it has none), or null if there is no
    // such account.
    async getUserEmail(username) {
        if (!(await this.ExistsUsername(username))) return null;
        return (await this.loadUserEmailAndNotices(username)).email;
    }

    // The account's part of a character load: [gems, looks, admin 0/1].
    // fallback: { gems, looks } for an old account that has none stored.
    //
    // Gems credited while the account was away ("gemsoffline": invite rewards,
    // admin credits) are added first -- here and not at login, because only a
    // character load is sure that the account isn't in game, where the next save
    // would write the old balance back. credits: told how many
    // (world/loadcredits.js). If they can't be added they wait for the next
    // load: it must not keep the character from loading.
    async loadPlayerUserInfo(username, fallback, credits) {
        const [gems, looks, admin] = await lockUser(username, async () => {
            const [stored, looks, admin, offline] = await this.readPlayerUserInfo(username);
            const credit = storedInt(offline) || 0;
            if (credit === 0) return [stored, looks, admin];
            const current = storedInt(stored);
            try {
                if (current === null) throw new Error('its gems are not a whole number');
                const total = clamp(current + credit, GEMS_MAX);
                await this.moveOfflineGems(username, total, credit);
                credits?.addedGems(credit);
                return [String(total), looks, admin];
            } catch (err) {
                console.warn('loadPlayerUserInfo: offline gems of ' + username + ' not added: ' + err);
                return [stored, looks, admin];
            }
        });
        // SECURITY: a number, always: the gameserver sends it back with every
        // save, and one without a number is refused.
        const hasGems = gems !== null && storedInt(gems) !== null;
        return [
            hasGems ? gems : fallback.gems || 0,
            looks === null ? fallback.looks || '' : looks,
            // null / "0" / "1" -> a plain 0/1, so the gameserver never has to guess.
            String(admin) === '1' ? 1 : 0
        ];
    }

    // ADMIN: sets (flag truthy) or clears (flag falsy) the account's admin
    // flag. False if there is no such account, so a typo'd username can't
    // create a stray record holding nothing but the flag.
    async setUserAdmin(username, flag) {
        if (!(await this.userExists(username))) return false;
        await this.setUserAdminFlag(username, flag);
        return true;
    }

    // Adds diff to the account's gems, kept within [0, GEMS_MAX] -- read, add
    // and write back under the account's lock.
    async modifyGems(username, diff) {
        await lockUser(username, async () => {
            const current = storedInt(await this.readUserGems(username));
            if (current === null) throw new Error('modifyGems: gems of ' + username + ' is not a whole number');
            await this.writeUserGems(username, clamp(current + (parseInt(diff, 10) || 0), GEMS_MAX));
        });
    }

    // Under the account's lock: it can clear "notices" (see addUserNotice()).
    async clearUserFields(username, fields) {
        await lockUser(username, () => this.deleteUserFields(username, fields));
    }

    // { email, notices }: the account's e-mail ('' if none) and its pending
    // notices (array of strings).
    async loadUserEmailAndNotices(username) {
        const [email, notices] = await this.readUserEmailAndNotices(username);
        return { email: email ? String(email) : '', notices: readNoticeList(notices).map(String) };
    }

    // Appends one line to the account's notices (shown once at the next
    // login -- user/loginhandler.js sendNotices), under the account's lock so
    // a notice added at the same moment by something else isn't lost.
    async addUserNotice(username, text) {
        await lockUser(username, async () => {
            const notices = readNoticeList(await this.readNotices(username));
            await this.writeNotices(username, [...notices, text]);
        });
    }
}
