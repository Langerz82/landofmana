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

// Remember-me tokens and invite codes for DatabaseLogic. Mixed into
// DatabaseLogic.prototype by ../databaselogic.js.

import { lockInvites, lockTokens } from './locks.js';

export default class AccessLogic {
    // Remember-me tokens (user/loginhandler.js handleLoginToken / handleMakeLoginToken):
    // logs out every device that remembered this account. Called when the
    // password is changed or reset, not when it's only re-hashed.
    revokeLoginTokens(username) {
        // Under the account's token lock, so a token being made at the same
        // moment (saveLoginToken()) can't slip between the read and the
        // delete and survive.
        lockTokens(username, (release) => {
            this.listLoginTokens(username, (err, hashes) => {
                this.deleteLoginTokens(username, err ? [] : hashes || [], () => release());
            });
        });
    }

    // Remember-me tokens (user/loginhandler.js handleMakeLoginToken /
    // handleLoginToken). Made under the account's token lock (see
    // revokeLoginTokens()).
    saveLoginToken(username, tokenHash, ttlSeconds, callback) {
        lockTokens(username, (release) => {
            this.writeLoginToken(username, tokenHash, ttlSeconds, (ok) => {
                release();
                callback(ok);
            });
        });
    }

    // callback(ok): the token belongs to `username` -- it is then renewed for
    // another ttlSeconds.
    useLoginToken(username, tokenHash, ttlSeconds, callback) {
        this.getLoginTokenOwner(tokenHash, (err, owner) => {
            if (err || owner !== username) {
                callback(false);
                return;
            }
            this.refreshLoginToken(username, tokenHash, ttlSeconds, () => {
                callback(true);
            });
        });
    }

    // Invite rate limit: drops sends older than windowMs, and if fewer than
    // `limit` remain, records this one (member = the invite code) -- the
    // check and the record under the account's invite lock, so two sends at
    // once can't both squeeze past the limit. callback(allowed,
    // countInWindow, oldestTimeInWindow); (false, -1, 0) on an error.
    reserveInviteSlot(username, now, windowMs, limit, member, callback) {
        lockInvites(username, (release) => {
            const fail = (err) => {
                release();
                console.warn('reserveInviteSlot: ' + err);
                callback(false, -1, 0);
            };
            this.readInviteLog(username, now - windowMs, (err, entries) => {
                if (err) return fail(err);
                const count = entries.length;
                if (count >= limit) {
                    release();
                    callback(false, count, count > 0 ? entries[0][1] : 0);
                    return;
                }
                this.addToInviteLog(username, member, now, windowMs, (err2) => {
                    if (err2) return fail(err2);
                    release();
                    callback(true, count + 1, 0);
                });
            });
        });
    }

    // Gives back a slot taken by reserveInviteSlot() (the invite couldn't be
    // saved).
    releaseInviteSlot(username, member) {
        lockInvites(username, (release) => {
            this.removeFromInviteLog(username, member, () => release());
        });
    }

    // Uses up an invite code: callback(fields) for a real invite (one with an
    // inviter), else callback(null).
    takeInvite(code, callback) {
        this.takeInviteRecord(code, (data) => {
            callback(data && typeof data === 'object' && data.inviter ? data : null);
        });
    }
}
