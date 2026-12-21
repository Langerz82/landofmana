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

// Password and token helpers for the account handlers (user/*.js).

import crypto from 'crypto';
import bcrypt from 'bcrypt';
import CryptoJS from 'crypto-js';

// FIX: added for checkUser()'s password-hash comparison below -- plain
// `!==` on a hash string short-circuits on the first mismatched character,
// a timing side channel against a real auth boundary. Not added to the
// shared Utils (shared/js/utils.js) since that file is also bundled into
// the browser client, where Node's `crypto` module isn't available.
export function safeCompare(a, b) {
    const bufA = Buffer.from(String(a), 'utf8');
    const bufB = Buffer.from(String(b), 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

// The name(s) a renamed account's password may have been hashed with: the
// stored old name, and the same with HTML entities decoded (old builds
// HTML-escaped usernames when saving them, but the client hashed what was typed).
export function legacyNameCandidates(legacyName) {
    const name = String(legacyName);
    const decoded = name
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;|&#34;/g, '"')
        .replace(/&#39;|&#x27;/g, "'")
        .replace(/&amp;/g, '&');
    return decoded === name ? [name] : [name, decoded];
}

// FIX: handleCreateUser() and checkUser() used to run AES-decrypt +
// JSON.parse on the client-supplied password blob outside any try -- a
// garbage blob threw ("Malformed UTF-8 data" / "Unexpected end of JSON
// input") and the client was left hanging with no reply. Returns the
// password string, or null if it can't be decoded.
export function decryptPassword(hash, challenge) {
    try {
        const bytes = CryptoJS.AES.decrypt(hash, challenge);
        const value = JSON.parse(bytes.toString(CryptoJS.enc.Utf8));
        return typeof value === 'string' && value.length > 0 ? value : null;
    } catch (e) {
        return null;
    }
}

// 8 characters, letters and digits that can't be confused with each other
// (no 0/O, 1/l/I) -- the temporary password e-mailed by handleForgotPassword.
const TEMP_PASSWORD_CHARS =
    'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
export function makeTempPassword() {
    let pw = '';
    for (let i = 0; i < 8; i++)
        pw += TEMP_PASSWORD_CHARS[crypto.randomInt(TEMP_PASSWORD_CHARS.length)];
    return pw;
}

// FIX: bcrypt was already imported into this file but never actually
// called anywhere -- passwords were hashed with a single round of salted
// SHA-1, a fast general-purpose hash with no configurable work factor and
// trivially brute-forceable at billions of guesses/sec on commodity GPU
// hardware if a DB dump ever leaked. New accounts (handleCreateUser below)
// and password resets (console/commands.js's changePassword) now hash with bcrypt
// instead, and checkUser() transparently upgrades existing legacy accounts
// to bcrypt on their next successful login. 10 rounds is bcrypt's own
// documented reasonable-default cost factor as of this writing.
export const BCRYPT_SALT_ROUNDS = 10;

// A bcrypt hash of a random secret nobody knows, made once at start-up. A
// login for a username that doesn't exist is checked against it (see
// DBLogic.loadUser), so it takes as long, and is answered the same way, as a
// wrong password for a real account.
export const DUMMY_BCRYPT_HASH = bcrypt.hashSync(
    crypto.randomBytes(32).toString('hex'),
    BCRYPT_SALT_ROUNDS
);

// Remember-me tokens (handleMakeLoginToken / handleLoginToken): 32 random
// bytes as hex, valid for LOGIN_TOKEN_TTL from their last use.
export const LOGIN_TOKEN_TTL = 60 * 24 * 60 * 60; // seconds
export const LOGIN_TOKEN_RE = /^[0-9a-f]{64}$/;
export const tokenHash = (token) => crypto.createHash('sha256').update(token).digest('hex');
