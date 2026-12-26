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

// Is this password (or token) right for this account? Only that: whether the
// account may log in now -- bans, already logged in -- is decided in
// loginhandler.js. Nothing here writes, sends or keeps count; the answer says
// what should be stored.
//
// A credential is one of
//   { method: 'password', hash, legacyHashes }
//       hash: the password as the client sends it (hashed with the username,
//       then encrypted with this connection's key, `challenge`);
//       legacyHashes: the same made with a renamed account's old name(s), or null
//   { method: 'token' }        a remember-me token, already checked
//   { method: 'crazygames' }   a CrazyGames sign-in, already verified

import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { Utils } from '../core/common.js';
import { sanitize } from '../core/sanitize.js';
import { BCRYPT_SALT_ROUNDS, DUMMY_BCRYPT_HASH, decryptPassword, legacyNameCandidates, safeCompare } from './security.js';

// Stands in for the record of an account that doesn't exist: nobody can match
// it, and trying takes as long as for a real one -- so neither the answer nor
// its timing tells which usernames exist.
export const NO_ACCOUNT = Object.freeze({ hash: DUMMY_BCRYPT_HASH, salt: '', ipAddresses: [] });

export const cleanUsername = (raw) => sanitize(raw).substr(0, 16).trim().toLowerCase();

// A password field of a packet, ready for decryptPassword().
export const unwrapPassword = (raw) => Utils.btoa(sanitize(raw));

// bcrypt hashes start with "$2a$"/"$2b$"/"$2y$", which a hex sha1 never does.
const isBcrypt = (hash) => typeof hash === 'string' && /^\$2[aby]\$/.test(hash);

// The stored hash is bcrypt, or, on an account not used for long, sha1(password
// + salt).
async function matchesStored(password, { hash, salt }) {
    if (isBcrypt(hash)) return bcrypt.compare(password, hash);
    const sha1 = crypto.createHash('sha1').update(password + (salt || '')).digest('hex');
    return typeof hash === 'string' && safeCompare(sha1, hash);
}

// The unused e-mailed password of a forgot-password request
// (accounthandler.js handleForgotPassword), unless it has expired.
async function matchesReset(password, { resetHash, resetExpires }) {
    return isBcrypt(resetHash) && parseInt(resetExpires, 10) > Date.now() && bcrypt.compare(password, resetHash);
}

const WRONG = Object.freeze({ status: 'wrong' });

// A right credential, and what it changes on the account:
//   newHash    store this bcrypt hash as the password, or null
//   clear      fields to drop. Any right credential cancels a pending
//              forgot-password reset: the owner can still get in, so a reset
//              somebody else asked for dies.
//   wasReset   the password was replaced: remembered devices are logged out
const right = (account, { newHash = null, clear = [], wasReset = false } = {}) => ({
    status: 'right',
    newHash,
    clear: isBcrypt(account.resetHash) ? [...clear, 'resetHash', 'resetExpires'] : clear,
    wasReset
});

// Resolves to { status: 'right', newHash, clear, wasReset }, { status: 'wrong' },
// or { status: 'renamed', names }: see checkRenamed().
export async function verifyCredential(account, credential, challenge) {
    if (credential.method !== 'password') return right(account);
    const password = decryptPassword(credential.hash, challenge);
    if (password === null) return WRONG;

    const result = account.legacy_name
        ? await checkRenamed(account, credential, password, challenge)
        : await checkPassword(account, password);
    if (result.status !== 'wrong' || !(await matchesReset(password, account))) return result;
    // Using the e-mailed password is what confirms the reset.
    return right(account, { newHash: account.resetHash, wasReset: true });
}

async function checkPassword(account, password) {
    if (!(await matchesStored(password, account))) return WRONG;
    if (isBcrypt(account.hash)) return right(account);
    // A sha1 hash: replace it, now that the password is at hand. If that fails,
    // the next login tries again.
    const newHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS).catch((err) => {
        console.error('checkPassword - bcrypt upgrade failed: ' + err.message);
        return null;
    });
    return right(account, { newHash });
}

// An account renamed by the name cleanup (database/redis/migrations/names.js):
// the client hashes the password with the username, so the stored one was made
// with the OLD name, kept in "legacy_name". The first login after the rename:
//  1. tries the password as it is (one set since then uses the new name);
//  2. otherwise answers 'renamed' with the old name(s), and the client sends the
//     login again with the password also hashed with those (legacyHashes);
//  3. one of those that matches proves the password: it is stored again for the
//     new name.
async function checkRenamed(account, { legacyHashes }, password, challenge) {
    const clear = ['legacy_name'];
    if (!legacyHashes) {
        if (await matchesStored(password, account)) return right(account, { clear });
        return { status: 'renamed', names: legacyNameCandidates(account.legacy_name) };
    }
    for (const hash of legacyHashes) {
        const oldPassword = decryptPassword(hash, challenge);
        if (oldPassword !== null && (await matchesStored(oldPassword, account)))
            return right(account, { newHash: await bcrypt.hash(password, BCRYPT_SALT_ROUNDS), clear });
    }
    return WRONG;
}
