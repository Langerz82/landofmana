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
    writeLoginToken(username, tokenHash, ttlSeconds) {
        return this.db.batch([
            ['setValue', 'loginToken', tokenHash, username, { ttlMs: ttlSeconds * 1000 }],
            ['setAdd', 'userLoginTokens', username, tokenHash],
            ['expire', 'userLoginTokens', username, ttlSeconds * 1000]
        ]);
    }

    getLoginTokenOwner(tokenHash) {
        return this.db.getValue('loginToken', tokenHash);
    }

    refreshLoginToken(username, tokenHash, ttlSeconds) {
        return this.db.batch([
            ['expire', 'loginToken', tokenHash, ttlSeconds * 1000],
            ['expire', 'userLoginTokens', username, ttlSeconds * 1000]
        ]);
    }

    listLoginTokens(username) {
        return this.db.setMembers('userLoginTokens', username);
    }

    deleteLoginTokens(username, tokenHashes) {
        return this.db.batch([
            ...tokenHashes.map((h) => ['remove', 'loginToken', h]),
            ['remove', 'userLoginTokens', username]
        ]);
    }

    // --- invites: "invite" records (expire), each account's "inviteLog" of
    // send times (the rate limit), and fields on the account.
    // fields: { inviter, ... }.
    saveInvite(code, fields, ttlSeconds) {
        return this.db.batch([
            ['setFields', 'invite', code, fields],
            ['expire', 'invite', code, ttlSeconds * 1000]
        ]);
    }

    // Reads and deletes the invite together, so it can only be used once: its
    // fields as stored, or null.
    takeInviteRecord(code) {
        return this.db.takeRecord('invite', code);
    }

    // The inviter's details for the invite checks (invites.js):
    // { username, ipAddresses, guest }, or null if there is no such account.
    async loadInviterInfo(username) {
        const [name, ipAddresses, guest] = await this.db.getFields('user', username, [
            'username', 'ipAddresses', 'guest'
        ]);
        if (!name) return null;
        return {
            username: String(name),
            ipAddresses: ipListCodec.toArray(ipAddresses),
            guest: String(guest) === '1'
        };
    }

    addInviteJoined(username) {
        return this.db.incrementField('user', username, 'invites_joined', 1);
    }

    // Takes (reads and clears) who invited this account: the inviter or null.
    // Cleared, so the reward is only given once.
    async takeInviteReward(username) {
        const inviter = await this.db.takeField('user', username, 'invitedBy');
        return inviter ? String(inviter) : null;
    }

    // The account's sends after dropping those at or before olderThan:
    // [[code, time], ...] oldest first.
    async readInviteLog(username, olderThan) {
        const results = await this.db.batch([
            ['sortedRemoveUpTo', 'inviteLog', username, olderThan],
            ['sortedRange', 'inviteLog', username]
        ]);
        return results[1];
    }

    addToInviteLog(username, member, time, ttlMs) {
        return this.db.batch([
            ['sortedAdd', 'inviteLog', username, time, member],
            ['expire', 'inviteLog', username, ttlMs]
        ]);
    }

    removeFromInviteLog(username, member) {
        return this.db.sortedRemove('inviteLog', username, member);
    }
}
