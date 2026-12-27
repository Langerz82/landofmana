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

// Account storage for DatabaseLogic: the "usernames" set, the "user" records
// (including the shared bank) and the CrazyGames links. Mixed into
// DatabaseLogic.prototype by ../databaselogic.js.

import {
    appearancesCodec,
    appearancesField,
    ipListCodec,
    itemsCodec,
    legacyLooksField,
    nameListCodec,
    userLooksFromStored,
    userRecordFromStored
} from '../storageformat.js';
import { keepIfLost } from '../failedsaves.js';

export default class AccountStore {
    // --- names: the "usernames" set of every account.
    hasUsername(name) {
        return this.db.setHas('usernames', null, name);
    }

    listUsernames() {
        return this.db.setMembers('usernames', null);
    }

    // Claims a username: false if another account has it (one atomic step).
    async reserveUsername(name) {
        return (await this.db.setAdd('usernames', null, name)) > 0;
    }

    unreserveUsername(name) {
        return this.db.setRemove('usernames', null, name);
    }

    // --- account records ("user")
    // A new account's whole record (accountlogic.js createAccount()).
    writeNewUser(username, account) {
        return this.db.batch([
            ['setAdd', 'usernames', null, username],
            // (anything left by a deleted account of that name)
            ['remove', 'user', username],
            ['setFields', 'user', username, {
                username,
                hash: account.hash,
                salt: '', // only the old sha1 hashes have one
                banTime: 0,
                banDuration: '',
                lastLoginTime: account.lastLoginTime,
                membership: 0,
                players: nameListCodec.write([]),
                gems: account.gems,
                [appearancesField]: appearancesCodec.encode(account.looks),
                ipAddresses: ipListCodec.write(account.ipAddresses),
                bank_gold: 0,
                bank: itemsCodec.write([]),
                email: account.email,
                guest: account.isGuest ? 1 : 0
            }]
        ]);
    }

    // The whole account record, decoded (userRecordFromStored()), with the
    // account's entry in the userserver-wide ban list as userBanTime.
    // null if there is no such record.
    async loadUserInfo(username) {
        const [record, userBanTime] = await this.db.batch([
            ['getRecord', 'user', username],
            ['getField', 'bans', null, username]
        ]);
        const data = userRecordFromStored(record);
        if (data === null || typeof data !== 'object') return null;
        data.userBanTime = userBanTime;
        return data;
    }

    // [gems, looks, admin, gemsoffline] as stored, for a gameserver load.
    async readPlayerUserInfo(username) {
        const [gems, looks, admin, offline, legacyLooks] = await this.db.getFields('user', username, [
            'gems', appearancesField, 'admin', 'gemsoffline', legacyLooksField
        ]);
        return [gems, userLooksFromStored(looks, legacyLooks), admin, offline];
    }

    savePassword(username, hash) {
        return this.db.setFields('user', username, { hash, salt: '' });
    }

    userExists(username) {
        return this.db.exists('user', username);
    }

    setUserAdminFlag(username, flag) {
        return flag
            ? this.db.setFields('user', username, { admin: '1' })
            : this.db.deleteFields('user', username, ['admin']);
    }

    deleteUserRecord(username) {
        return this.db.remove('user', username);
    }

    // What else is stored for an account under ids of its own: its CrazyGames
    // user (or null) and its remember-me tokens.
    async loadAccountLinks(username) {
        const [cgUserId, tokenHashes] = await this.db.batch([
            ['getField', 'user', username, 'crazygames'],
            ['setMembers', 'userLoginTokens', username]
        ]);
        return { cgUserId, tokenHashes };
    }

    // Everything of an account and its characters, in one batch: half an account
    // could not be logged in to, and would keep its name taken.
    removeAccountRecords(username, playerNames, cgUserId, tokenHashes) {
        return this.db.batch([
            ...playerNames.flatMap((name) => [
                ['remove', 'player', name],
                ['setRemove', 'playerNames', null, name]
            ]),
            ...(cgUserId ? [['remove', 'crazyGamesUser', cgUserId]] : []),
            ...tokenHashes.map((hash) => ['remove', 'loginToken', hash]),
            ['remove', 'userLoginTokens', username],
            ['remove', 'user', username],
            ['setRemove', 'usernames', null, username]
        ]);
    }

    // False if newName has a record already.
    async renameUserRecord(oldName, newName, fields) {
        // (the fields would be written even if the rename found nothing to do)
        const [found, taken] = await this.db.batch([['exists', 'user', oldName], ['exists', 'user', newName]]);
        if (!found || taken) return false;
        const [renamed] = await this.db.batch([
            ['rename', 'user', oldName, newName],
            ['setFields', 'user', newName, fields]
        ]);
        return renamed;
    }

    // The names of the account's characters.
    async getUserPlayerNames(username) {
        return nameListCodec.toArray(await this.db.getField('user', username, 'players'));
    }

    setUserPlayerNames(username, names) {
        return this.db.setFields('user', username, { players: nameListCodec.write(names) });
    }

    setUserIpAddresses(username, addresses) {
        return this.db.setFields('user', username, { ipAddresses: ipListCodec.write(addresses) });
    }

    setUserEmail(username, email) {
        return this.db.setFields('user', username, { email });
    }

    setUserLastLoginTime(username, value) {
        return this.db.setFields('user', username, { lastLoginTime: value });
    }

    // Sets several account fields together.
    setUserFields(username, fields) {
        return this.db.batch([['setFields', 'user', username, fields]]);
    }

    deleteUserFields(username, fields) {
        return this.db.deleteFields('user', username, fields);
    }

    // [email, notices] as stored.
    readUserEmailAndNotices(username) {
        return this.db.getFields('user', username, ['email', 'notices']);
    }

    readNotices(username) {
        return this.db.getField('user', username, 'notices');
    }

    writeNotices(username, notices) {
        return this.db.setFields('user', username, { notices: JSON.stringify(notices) });
    }

    readUserGems(username) {
        return this.db.getField('user', username, 'gems');
    }

    writeUserGems(username, value) {
        return this.db.setFields('user', username, { gems: value });
    }

    // `credit` of the staged gems is in `gems` now: both or neither. (Taken off,
    // not cleared: more may have been staged since it was read.)
    moveOfflineGems(username, gems, credit) {
        return this.db.batch([
            ['setFields', 'user', username, { gems }],
            ['incrementField', 'user', username, 'gemsoffline', -credit]
        ]);
    }

    // Staged gems credit/debit (added to gems at the next character load): one
    // atomic increment of "gemsoffline", left unclamped -- it's a signed
    // delta, not a balance.
    addUserGemsOffline(username, amount) {
        console.info('addUserGemsOffline: ' + username + ' ' + amount);
        return this.keepGemsIfLost(username, amount, () =>
            this.db.incrementField('user', username, 'gemsoffline', amount)
        );
    }

    // Runs give(), which gives the account gems; if it fails, they can still be
    // staged by hand (failedsaves.js).
    keepGemsIfLost(username, amount, give) {
        const stored = () => [['incrementField', 'user', username, 'gemsoffline', amount]];
        const save = {
            logic: () => [['addUserGemsOffline', username, amount]],
            parts: [{ name: 'gems for ' + username, stored }],
            once: true
        };
        return keepIfLost([save], give);
    }

    // --- banks: the account's shared bank, or (accounts the bank merge
    // left alone) each character's own -- see loadUserBank().
    // null when the account has no shared bank.
    async readAccountBank(username) {
        const data = await this.db.getField('user', username, 'bank');
        return data != null ? itemsCodec.read(data) : null;
    }

    readBankGold(username) {
        return this.db.getField('user', username, 'bank_gold');
    }

    // Accounts renamed by the name cleanup, waiting for their e-mail
    // (renamenotices.js).
    loadRenameEmailQueue() {
        return this.db.setMembers('renameEmailQueue', null);
    }

    removeFromRenameEmailQueue(username) {
        return this.db.setRemove('renameEmailQueue', null, username);
    }

    // --- CrazyGames accounts (user/crazygames.js): "crazyGamesUser" (CrazyGames
    // userId -> username) and the account's "crazygames" field (that userId).

    // The linked username, or null.
    async getCrazyGamesAccount(cgUserId) {
        return (await this.db.getValue('crazyGamesUser', cgUserId)) || null;
    }

    // Links only when neither the CrazyGames user nor the account is linked
    // yet: whether it did.
    async linkCrazyGames(cgUserId, username) {
        if (await this.db.getField('user', username, 'crazygames')) return false;
        if (!(await this.db.setValue('crazyGamesUser', cgUserId, username, { onlyIfNew: true }))) return false;
        try {
            await this.db.setFields('user', username, { crazygames: cgUserId });
        } catch (err) {
            await this.db.remove('crazyGamesUser', cgUserId);
            throw err;
        }
        return true;
    }

    // After the account was renamed (SAVE ACCOUNT): point its CrazyGames link
    // at the new name.
    async relinkCrazyGames(username) {
        const cgUserId = await this.db.getField('user', username, 'crazygames');
        if (cgUserId) await this.db.setValue('crazyGamesUser', cgUserId, username);
    }
}
