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

import { inBackground } from '../../core/background.js';
import { lockInvites, lockTokens } from './locks.js';

export default class AccessLogic {
    // Logs out every device that remembered this account: when the password is
    // changed or reset (not when it's only re-hashed), or the account deleted.
    // Under the account's token lock, so a token being made at the same moment
    // (saveLoginToken()) can't slip between the read and the delete and survive.
    async revokeLoginTokens(username) {
        await lockTokens(username, async () => {
            const hashes = await this.listLoginTokens(username);
            await this.deleteLoginTokens(username, hashes);
        });
    }

    async saveLoginToken(username, tokenHash, ttlSeconds) {
        await lockTokens(username, () => this.writeLoginToken(username, tokenHash, ttlSeconds));
    }

    // Whether the token belongs to `username` -- it is then renewed for another
    // ttlSeconds.
    async useLoginToken(username, tokenHash, ttlSeconds) {
        if ((await this.getLoginTokenOwner(tokenHash)) !== username) return false;
        inBackground(this.refreshLoginToken(username, tokenHash, ttlSeconds), 'renewing a login token');
        return true;
    }

    // Invite rate limit: drops sends older than windowMs, and if fewer than
    // `limit` remain, records this one (member = the invite code) -- the
    // check and the record under the account's invite lock, so two sends at
    // once can't both squeeze past the limit. { allowed, count, oldest }: the
    // sends in the window, this one included, and when the oldest was.
    async reserveInviteSlot(username, now, windowMs, limit, member) {
        return lockInvites(username, async () => {
            const sends = await this.readInviteLog(username, now - windowMs);
            if (sends.length >= limit) {
                return { allowed: false, count: sends.length, oldest: sends.length > 0 ? sends[0][1] : 0 };
            }
            await this.addToInviteLog(username, member, now, windowMs);
            return { allowed: true, count: sends.length + 1, oldest: 0 };
        });
    }

    // Gives back a slot taken by reserveInviteSlot() (the invite couldn't be
    // saved).
    async releaseInviteSlot(username, member) {
        await lockInvites(username, () => this.removeFromInviteLog(username, member));
    }

    // Uses up an invite code: its fields for a real invite (one with an
    // inviter), else null.
    async takeInvite(code) {
        const invite = await this.takeInviteRecord(code);
        return invite && invite.inviter ? invite : null;
    }
}
