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

// Remember-me token and invite storage for DatabaseLogic. Mixed into
// DatabaseLogic.prototype by ../databaselogic.js.

import { ipListCodec } from '../storageformat.js';

export default class AccessStore {
    // --- remember-me tokens: "loginToken" (token hash -> username, expires)
    // and "userLoginTokens" (an account's token hashes).
    writeLoginToken(username, tokenHash, ttlSeconds, callback) {
        this.db.batch(
            [
                ['setValue', 'loginToken', tokenHash, username, { ttlMs: ttlSeconds * 1000 }],
                ['setAdd', 'userLoginTokens', username, tokenHash],
                ['expire', 'userLoginTokens', username, ttlSeconds * 1000]
            ],
            (err) => callback(!err)
        );
    }

    getLoginTokenOwner(tokenHash, callback) {
        this.db.getValue('loginToken', tokenHash, callback);
    }

    refreshLoginToken(username, tokenHash, ttlSeconds, callback) {
        this.db.batch(
            [
                ['expire', 'loginToken', tokenHash, ttlSeconds * 1000],
                ['expire', 'userLoginTokens', username, ttlSeconds * 1000]
            ],
            () => callback()
        );
    }

    listLoginTokens(username, callback) {
        this.db.setMembers('userLoginTokens', username, callback);
    }

    deleteLoginTokens(username, tokenHashes, callback) {
        this.db.batch(
            [
                ...tokenHashes.map((h) => ['remove', 'loginToken', h]),
                ['remove', 'userLoginTokens', username]
            ],
            () => callback()
        );
    }

    // --- invites: "invite" records (expire), each account's "inviteLog" of
    // send times (the rate limit), and fields on the account.
    // fields: { inviter, ... }. callback(ok).
    saveInvite(code, fields, ttlSeconds, callback) {
        this.db.batch(
            [
                ['setFields', 'invite', code, fields],
                ['expire', 'invite', code, ttlSeconds * 1000]
            ],
            (err) => callback(!err)
        );
    }

    // Reads and deletes the invite together, so it can only be used once.
    // callback(fields as stored, or null).
    takeInviteRecord(code, callback) {
        this.db.takeRecord('invite', code, (err, data) => {
            callback(err ? null : data);
        });
    }

    // The inviter's details for the invite checks (invites.js):
    // callback({ username, ipAddresses, guest }) or callback(null).
    loadInviterInfo(username, callback) {
        this.db.getFields('user', username, ['username', 'ipAddresses', 'guest'], (err, reply) => {
            if (err || !Array.isArray(reply) || !reply[0]) {
                callback(null);
                return;
            }
            callback({
                username: String(reply[0]),
                ipAddresses: ipListCodec.toArray(reply[1]),
                guest: String(reply[2]) === '1'
            });
        });
    }

    addInviteJoined(username) {
        this.db.incrementField('user', username, 'invites_joined', 1);
    }

    // Takes (reads and clears) who invited this account: callback(inviter or
    // null). Cleared, so the reward is only given once.
    takeInviteReward(username, callback) {
        this.db.takeField('user', username, 'invitedBy', (err, inviter) => {
            if (err) {
                console.warn('takeInviteReward: ' + JSON.stringify(err));
                callback(null);
                return;
            }
            callback(inviter ? String(inviter) : null);
        });
    }

    // The account's sends after dropping those at or before olderThan:
    // callback(err, [[code, time], ...]) oldest first.
    readInviteLog(username, olderThan, callback) {
        this.db.batch(
            [
                ['sortedRemoveUpTo', 'inviteLog', username, olderThan],
                ['sortedRange', 'inviteLog', username]
            ],
            (err, results) => {
                if (err) return callback(err);
                callback(null, results[1]);
            }
        );
    }

    addToInviteLog(username, member, time, ttlMs, callback) {
        this.db.batch(
            [
                ['sortedAdd', 'inviteLog', username, time, member],
                ['expire', 'inviteLog', username, ttlMs]
            ],
            (err) => callback(err)
        );
    }

    removeFromInviteLog(username, member, callback) {
        this.db.sortedRemove('inviteLog', username, member, callback);
    }
}
