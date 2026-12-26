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

// Message shapes for the userserver's inbound traffic, checked before any
// handler runs (rejectlog.js's checkWithReason(), called by user/user.js and
// worldhandler.js):
//   - CU_* (game client -> userserver): described here.
//   - WU_* (gameserver -> userserver): described once, for both servers, in
//     shared/server/protocol/worlduser.js -- check() hands those to it.
//
// Shapes are Zod schemas (https://zod.dev). A failed check logs the reason
// (which field, and why) with console.error; checkWithReason() captures that
// line for reject.log.

import { Types } from '../core/common.js';
import protocol from './protocol.js';

const { LIMITS } = protocol;
const { numberField, stringField, arrayField, tupleField, describeZodError } =
    protocol.fields;

const usernameLenMin = LIMITS.usernameLenMin;
const usernameLenMax = LIMITS.usernameLenMax;
const playerNameLenMin = LIMITS.playerNameLenMin;
const playerNameLenMax = LIMITS.playerNameLenMax;
// The client's AES-wrapped password (see redact.js).
const userHashLenMin = 120;
const userHashLenMax = 120;
// Optional e-mail on CU_CREATE_USER. Only the length is checked here (so an
// old client that sends no e-mail, or a blank one, still passes); the actual
// address format is checked in user/accounthandler.js's handleCreateUser, which answers
// with an 'invalidemail' UC_ERROR instead of closing the connection.
// 254 = the longest address RFC 5321 allows.
const userEmailLenMax = 254;
// Optional invite code on CU_CREATE_USER / CU_UPGRADE_GUEST (invites.js). Room
// for a code typed with spaces or dashes; its real shape is checked there.
const inviteCodeLenMax = 20;
const maxWorldCount = 10;
// A CrazyGames user token (JWT); real ones are about 1 KB.
const crazyGamesTokenLenMax = 8192;
const maxPlayersPerUser = 20;

// FIX: a refused packet was logged whole, up to 1 MB each time, so a client could
// fill the disk with console.log. (reject.log has more of it.)
const MAX_LOGGED_CHARS = 500;
const forLog = (message) => {
    const text = JSON.stringify(message);
    return text.length > MAX_LOGGED_CHARS ? text.slice(0, MAX_LOGGED_CHARS) + ' ...' : text;
};

class FormatChecker {
    constructor() {
        this.formats = {};

        this.formats[Types.UserMessages.CU_CREATE_USER] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(userHashLenMin, userHashLenMax),
            // Optional e-mail (missing, or '' when the player left it blank).
            stringField(0, userEmailLenMax).optional(),
            // Optional invite code ('' = none).
            stringField(0, inviteCodeLenMax).optional()
        ]);
        // [new password hash] -- same AES-wrapped form as CU_LOGIN_USER's.
        // Only accepted once logged in (user/accounthandler.js handleChangePassword).
        this.formats[Types.UserMessages.CU_CHANGE_PASSWORD] = tupleField([
            stringField(userHashLenMin, userHashLenMax)
        ]);
        // [username, email] -- the e-mail's format is checked in user/user.js
        // handleForgotPassword ('invalidemail'), only its length here.
        this.formats[Types.UserMessages.CU_FORGOT_PASSWORD] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(0, userEmailLenMax)
        ]);
        // [email] -- '' clears it; the format is checked in user/accounthandler.js handleUpdateEmail.
        this.formats[Types.UserMessages.CU_UPDATE_EMAIL] = tupleField([
            stringField(0, userEmailLenMax)
        ]);
        // [guest username, hash] -- the name's "guest" + 8 characters shape is
        // checked in user/accounthandler.js handleCreateGuest.
        this.formats[Types.UserMessages.CU_CREATE_GUEST] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(userHashLenMin, userHashLenMax)
        ]);
        // [new username, new password hash, e-mail ('' = none)] -- same fields as
        // CU_CREATE_USER. Only accepted once logged in (user/accounthandler.js handleUpgradeGuest).
        this.formats[Types.UserMessages.CU_UPGRADE_GUEST] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(userHashLenMin, userHashLenMax),
            stringField(0, userEmailLenMax).optional(),
            // Optional invite code ('' = none) -- the code the guest arrived with.
            stringField(0, inviteCodeLenMax).optional()
        ]);
        // [username, remember-me token] -- 64 hex chars (user/loginhandler.js handleLoginToken).
        this.formats[Types.UserMessages.CU_LOGIN_TOKEN] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(64, 64)
        ]);
        this.formats[Types.UserMessages.CU_MAKE_LOGIN_TOKEN] = tupleField([]);
        // [CrazyGames JWT, create 0/1] / [CrazyGames JWT] -- verified in
        // user/crazygames.js; only the length is checked here.
        this.formats[Types.UserMessages.CU_LOGIN_CRAZYGAMES] = tupleField([
            stringField(20, crazyGamesTokenLenMax),
            numberField(0, 1)
        ]);
        this.formats[Types.UserMessages.CU_LINK_CRAZYGAMES] = tupleField([
            stringField(20, crazyGamesTokenLenMax)
        ]);
        // [friend's e-mail] ('' = just make an invite link). Only accepted once
        // logged in (user/accounthandler.js handleSendInvite), which checks the e-mail's format.
        this.formats[Types.UserMessages.CU_SEND_INVITE] = tupleField([
            stringField(0, userEmailLenMax)
        ]);
        // [username, hash, legacyHashes?] -- legacyHashes: the same password
        // hashed with the account's old name(s), sent only after the server
        // answered 'legacyname' (an account renamed by the name cleanup, see
        // user/credentials.js checkRenamed).
        this.formats[Types.UserMessages.CU_LOGIN_USER] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(userHashLenMin, userHashLenMax),
            arrayField(stringField(userHashLenMin, userHashLenMax), 1, 2).optional()
        ]);
        this.formats[Types.UserMessages.CU_LOGIN_PLAYER] = tupleField([
            numberField(0, maxWorldCount),
            numberField(0, maxPlayersPerUser)
        ]);
        this.formats[Types.UserMessages.CU_CREATE_PLAYER] = tupleField([
            numberField(0, maxWorldCount),
            stringField(playerNameLenMin, playerNameLenMax)
        ]);
        // FIX (pre-existing, kept): CU_REMOVE_USER had no entry here at all.
        // check()'s final `else` branch rejects and closes the connection for
        // any message type not present in `this.formats`, and user/user.js's
        // listener runs check() on every inbound message before dispatch -- so
        // every CU_REMOVE_USER packet failed validation and account deletion
        // never worked. Client sends [CU_REMOVE_USER, username, hash] (see
        // client/js/userclient.js sendRemoveUser), same shape as CU_LOGIN_USER.
        this.formats[Types.UserMessages.CU_REMOVE_USER] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(userHashLenMin, userHashLenMax)
        ]);
    }

    check(msg) {
        const message = msg.slice(0);
        const type = message.shift();

        if (protocol.isWorldToUser(type)) {
            const res = protocol.check(msg);
            if (!res.ok) console.error(res.name + ' format failed: ' + res.reason);
            return res.ok;
        }

        if (this.formats[type]) {
            const res = this.formats[type].safeParse(message);
            if (!res.success) {
                console.error(
                    `Message type ${type} format failed: ${describeZodError(res.error)}`
                );
                console.warn('message=' + forLog(message));
            }
            return res.success;
        }

        console.info(new Error().stack);
        console.error('Unknown message type: ' + forLog([type]));
        console.warn('message=' + forLog(message));
        return false;
    }
}

const checker = new FormatChecker();

export default checker;
