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

export default class AccountStore {
    // --- names: the "usernames" set of every account.
    hasUsername(name, callback) {
        this.db.setHas('usernames', null, name, callback);
    }

    listUsernames(callback) {
        this.db.setMembers('usernames', null, callback);
    }

    // Claims a username (only one account can add it). callback(name, ok, err).
    reserveUsername(name, callback) {
        this.db.setAdd('usernames', null, name, (err, added) => {
            if (callback) callback(name, !err && !!added, err);
        });
    }

    unreserveUsername(name, callback) {
        this.db.setRemove('usernames', null, name, (err) => {
            if (callback) callback(name, !err, err);
        });
    }

    // --- account records ("user")
    // A new account's whole record (data: see createUserValues()).
    // callback(username, data, err).
    writeUserInfo(username, data, callback) {
        this.db.batch(
            [
                ['setAdd', 'usernames', null, username],
                ['setFields', 'user', username, {
                    username: username,
                    hash: data[0],
                    salt: data[1],
                    banTime: data[2],
                    banDuration: data[3],
                    lastLoginTime: data[4],
                    membership: data[5],
                    players: nameListCodec.write(data[6] || []),
                    gems: data[7],
                    [appearancesField]: appearancesCodec.encode(data[8]),
                    ipAddresses: ipListCodec.write(data[9] || []),
                    bank_gold: data[10],
                    bank: itemsCodec.write(data[11] || []),
                    email: data[12] || '',
                    guest: data[13] ? 1 : 0
                }]
            ],
            (err) => {
                if (err) console.error('writeUserInfo u:' + username + ': ' + err);
                if (callback) callback(username, data, err || null);
            }
        );
    }

    // The account part of a gameserver save: [gems, looks, bank gold].
    // callback(username, playerName, data, err).
    writePlayerUserInfo(username, playerName, data, callback) {
        this.db.batch(
            [
                ['setAdd', 'usernames', null, username],
                ['setFields', 'user', username, {
                    gems: data[0],
                    [appearancesField]: appearancesCodec.encode(data[1])
                }],
                ['deleteFields', 'user', username, [legacyLooksField]],
                ['setFields', 'user', username, { bank_gold: data[2] }]
            ],
            (err) => {
                if (err) console.error('writePlayerUserInfo u:' + username + ': ' + err);
                if (callback) callback(username, playerName, data, err || null);
            }
        );
    }

    // The whole account record, decoded (userRecordFromStored()), with the
    // staged "gemsoffline" credit cleared (loadUser() folds it into gems) and
    // the account's entry in the userserver-wide ban list as userBanTime.
    // callback(username, data), or callback(username, null) on an error or
    // a missing record.
    loadUserInfo(username, callback) {
        this.db.batch(
            [
                ['getRecord', 'user', username],
                ['deleteFields', 'user', username, ['gemsoffline']],
                ['getField', 'bans', null, username]
            ],
            (err, raw) => {
                if (err || !Array.isArray(raw)) {
                    console.error('loadUserInfo ' + username + ': ' + err);
                    if (callback) callback(username, null);
                    return;
                }
                const data = userRecordFromStored(raw[0]);
                if (data === null || !(typeof data === 'object')) {
                    if (callback) callback(username, null);
                    return;
                }
                data.userBanTime = raw[2];
                if (callback) callback(username, data);
            }
        );
    }

    // [gems, looks, admin] for a gameserver load; callback(username, data),
    // or callback(username, null) on an error.
    readPlayerUserInfo(username, callback) {
        this.db.getFields('user', username, ['gems', appearancesField, 'admin', legacyLooksField], (err, raw) => {
            if (err || !Array.isArray(raw)) {
                console.error('readPlayerUserInfo ' + username + ': ' + err);
                if (callback) callback(username, null);
                return;
            }
            if (callback) callback(username, [raw[0], userLooksFromStored(raw[1], raw[3]), raw[2]]);
        });
    }

    savePassword(username, hash, salt) {
        this.db.setFields('user', username, { hash: hash, salt: salt });
    }

    userExists(username, callback) {
        this.db.exists('user', username, callback);
    }

    setUserAdminFlag(username, flag, callback) {
        if (flag) this.db.setFields('user', username, { admin: '1' }, callback);
        else this.db.deleteFields('user', username, ['admin'], callback);
    }

    deleteUserRecord(username, callback) {
        this.db.remove('user', username, (err) => {
            if (callback) callback(username, !err, err);
        });
    }

    renameUserRecord(oldName, newName, callback) {
        this.db.rename('user', oldName, newName, (err, renamed) => {
            if (callback) callback(!err && renamed, err);
        });
    }

    // The account's characters: callback(username, names) -- null on an
    // error (not []: an empty list would look like an account with no
    // characters, and createPlayerNameInUser() would then save a list
    // holding only the new one).
    getUserPlayerNames(username, callback) {
        this.db.getField('user', username, 'players', (err, reply) => {
            if (err) {
                console.error('getUserPlayerNames ' + username + ': ' + err);
                if (callback) callback(username, null);
                return;
            }
            if (callback) callback(username, nameListCodec.toArray(reply));
        });
    }

    setUserPlayerNames(username, names, callback) {
        this.db.setFields('user', username, { players: nameListCodec.write(names) }, (err) => {
            if (callback) callback(username, !err, err);
        });
    }

    setUserIpAddresses(username, addresses, callback) {
        this.db.setFields('user', username, { ipAddresses: ipListCodec.write(addresses) }, (err) => {
            if (callback) callback(username, !err, err);
        });
    }

    setUserEmail(username, email, callback) {
        this.db.setFields('user', username, { email: email }, (err) => {
            if (callback) callback(username, !err, err);
        });
    }

    setUserLastLoginTime(username, value, callback) {
        this.db.setFields('user', username, { lastLoginTime: value }, (err) => {
            if (callback) callback(username, !err, err);
        });
    }

    // Sets several account fields together. callback(ok, err).
    setUserFields(username, fields, callback) {
        this.db.batch([['setFields', 'user', username, fields]], (err) => {
            if (callback) callback(!err, err);
        });
    }

    deleteUserFields(username, fields, callback) {
        this.db.deleteFields('user', username, fields, (err) => {
            if (callback) callback(!err, err);
        });
    }

    // [email, notices] as stored.
    readUserEmailAndNotices(username, callback) {
        this.db.getFields('user', username, ['email', 'notices'], callback);
    }

    readNotices(username, callback) {
        this.db.getField('user', username, 'notices', callback);
    }

    writeNotices(username, notices, callback) {
        this.db.setFields('user', username, { notices: JSON.stringify(notices) }, callback);
    }

    readUserGems(username, callback) {
        this.db.getField('user', username, 'gems', callback);
    }

    writeUserGems(username, value, callback) {
        this.db.setFields('user', username, { gems: value }, callback);
    }

    // Staged gems credit/debit (folded into gems at the next login): one
    // atomic increment of "gemsoffline", left unclamped -- it's a signed
    // delta, not a balance.
    addUserGemsOffline(username, amount) {
        console.info('addUserGemsOffline: ' + username + ' ' + amount);
        this.db.incrementField('user', username, 'gemsoffline', amount, (err) => {
            if (err) console.warn('addUserGemsOffline: save error, ' + JSON.stringify(err));
        });
    }

    // --- banks: the account's shared bank, or (accounts the bank merge
    // left alone) each character's own -- see loadUserBank().
    // callback(err, items or null) -- null when the account has no shared bank.
    readAccountBank(username, callback) {
        this.db.getField('user', username, 'bank', (err, data) => {
            if (err) return callback(err);
            callback(null, data != null ? itemsCodec.read(data) : null);
        });
    }

    writeAccountBank(username, items, callback) {
        this.db.setFields('user', username, { bank: itemsCodec.write(items) }, callback);
    }

    // Accounts renamed by the name cleanup, waiting for their e-mail
    // (renamenotices.js). callback(names).
    loadRenameEmailQueue(callback) {
        this.db.setMembers('renameEmailQueue', null, (err, names) => {
            callback(err ? [] : names || []);
        });
    }

    removeFromRenameEmailQueue(username, callback) {
        this.db.setRemove('renameEmailQueue', null, username, () => {
            if (callback) callback();
        });
    }

    // --- CrazyGames accounts (user/crazygames.js): "crazyGamesUser" (CrazyGames
    // userId -> username) and the account's "crazygames" field (that userId).

    // callback(username or null, err)
    getCrazyGamesAccount(cgUserId, callback) {
        this.db.getValue('crazyGamesUser', cgUserId, (err, name) => {
            callback(err ? null : name || null, err);
        });
    }

    // Links only when neither the CrazyGames user nor the account is linked
    // yet. callback(ok)
    linkCrazyGames(cgUserId, username, callback) {
        this.db.getField('user', username, 'crazygames', (err, existing) => {
            if (err || existing) {
                callback(false);
                return;
            }
            this.db.setValue('crazyGamesUser', cgUserId, username, { onlyIfNew: true }, (err2, stored) => {
                if (err2 || !stored) {
                    callback(false);
                    return;
                }
                this.db.setFields('user', username, { crazygames: cgUserId }, (err3) => {
                    if (err3) this.db.remove('crazyGamesUser', cgUserId, () => {});
                    callback(!err3);
                });
            });
        });
    }

    // After the account was renamed (SAVE ACCOUNT): point its CrazyGames link
    // at the new name.
    relinkCrazyGames(username) {
        this.db.getField('user', username, 'crazygames', (err, cgUserId) => {
            if (!err && cgUserId) this.db.setValue('crazyGamesUser', cgUserId, username, {}, () => {});
        });
    }

    // Before the account is deleted: free its CrazyGames user (who gets a new
    // account on their next CrazyGames login). Read before the delete, which
    // the single Redis connection runs after this read.
    unlinkCrazyGames(username) {
        this.db.getField('user', username, 'crazygames', (err, cgUserId) => {
            if (!err && cgUserId) this.db.remove('crazyGamesUser', cgUserId, () => {});
        });
    }
}
