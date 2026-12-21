// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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

// CrazyGames accounts (the Godot client's CrazyGames build; CrazyGames
// account integration requirements). A CrazyGames player is identified by the
// user token the CrazyGames SDK gives the game (getUserToken(): an RS256 JWT
// signed by CrazyGames). It is verified here with CrazyGames' public key and
// its gameId must be this game's (config.json "crazygames_game_id" -- without
// it CrazyGames logins are refused). The token's userId is then linked to one
// Land of Mana account:
//   "crazyGamesUser" value  CrazyGames userId -> username
//   u:<username> field      "crazygames" = that userId
//
// CU_LOGIN_CRAZYGAMES [token, create]: log in to the linked account. With no
//   linked account: create = 1 makes a new one (a guest-style account with a
//   server-made "guest" name and a random password nobody knows -- it's only
//   reachable through CrazyGames) and links it; create = 0 answers
//   'cgnotlinked', so a client that has a guest account on the device can log
//   in to it and link that instead (keeps its characters).
//   Before the player list: 'cgaccount' [username]. Errors: 'cginvalid' (bad,
//   expired or other game's token, or no crazygames_game_id), 'guestlimit',
//   'servererror'.
// CU_LINK_CRAZYGAMES [token], once logged in: links this account to the
//   token's CrazyGames user. 'cglinked', or 'cglinkfail' (either side is
//   already linked), 'cginvalid'.

import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { Types } from '../core/common.js';
import { MainConfig, DBLogic } from '../core/context.js';
import { BCRYPT_SALT_ROUNDS } from './security.js';
import { GUEST_NAME_RE, allowGuestFrom } from './limits.js';

const PUBLIC_KEY_URL = 'https://sdk.crazygames.com/publicKey.json';
// CrazyGames may change their key: a cached key is used for a while, and a
// token that fails with it is checked once more against a freshly fetched key
// (at most one refetch per KEY_REFETCH_MS, so bad tokens can't hammer them).
const KEY_TTL_MS = 10 * 60 * 1000;
const KEY_REFETCH_MS = 60 * 1000;
const NAME_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

let cachedKey = null;
let cachedAt = 0;
let fetching = null;
let warnedNoGameId = false;

function fetchPublicKey() {
    if (fetching) return fetching;
    fetching = (async () => {
        try {
            const resp = await fetch(PUBLIC_KEY_URL, { signal: AbortSignal.timeout(5000) });
            if (!resp.ok) throw new Error('HTTP ' + resp.status);
            const json = await resp.json();
            if (typeof json.publicKey !== 'string' || json.publicKey === '') {
                throw new Error('no publicKey in the answer');
            }
            cachedKey = json.publicKey;
            cachedAt = Date.now();
        } catch (e) {
            console.warn('CrazyGames: could not fetch the public key: ' + e.message);
        } finally {
            fetching = null;
        }
        return cachedKey;
    })();
    return fetching;
}

async function getPublicKey(refresh) {
    const age = Date.now() - cachedAt;
    if (cachedKey && age < (refresh ? KEY_REFETCH_MS : KEY_TTL_MS)) return refresh ? null : cachedKey;
    return fetchPublicKey();
}

const b64url = (s) => Buffer.from(s, 'base64url');

// Resolves to { userId, username } for a valid token of this game, else null.
export async function verifyCrazyGamesToken(token) {
    const gameId = MainConfig && MainConfig.crazygames_game_id;
    if (!gameId) {
        if (!warnedNoGameId) {
            warnedNoGameId = true;
            console.warn('CrazyGames: "crazygames_game_id" is not set in config.json -- CrazyGames logins are refused.');
        }
        return null;
    }
    const parts = String(token).split('.');
    if (parts.length !== 3) return null;
    let header;
    let payload;
    try {
        header = JSON.parse(b64url(parts[0]).toString('utf8'));
        payload = JSON.parse(b64url(parts[1]).toString('utf8'));
    } catch (e) {
        return null;
    }
    if (!header || header.alg !== 'RS256' || !payload || typeof payload !== 'object') return null;

    const signed = Buffer.from(parts[0] + '.' + parts[1]);
    const signature = b64url(parts[2]);
    const check = (key) => {
        try {
            return crypto.verify('RSA-SHA256', signed, key, signature);
        } catch (e) {
            return false;
        }
    };
    let key = await getPublicKey(false);
    let ok = !!key && check(key);
    if (!ok) {
        key = await getPublicKey(true);
        ok = !!key && check(key);
    }
    if (!ok) return null;

    const now = Date.now() / 1000;
    if (typeof payload.exp !== 'number' || payload.exp < now - 30) return null;
    if (String(payload.gameId) !== String(gameId)) return null;
    if (!payload.userId) return null;
    return {
        userId: String(payload.userId),
        username: typeof payload.username === 'string' ? payload.username : ''
    };
}

function randomGuestName() {
    let name = 'guest';
    for (let i = 0; i < 8; i++) name += NAME_CHARS[crypto.randomInt(NAME_CHARS.length)];
    return name;
}

class CrazyGamesHandler {
    handleLoginCrazyGames(message) {
        if (!this.canStartAuth()) return;
        const token = String(message[0]);
        const create = message[1] === 1;
        const send = (...data) => this.connection.send([Types.UserMessages.UC_ERROR, ...data]);
        const fail = (code) => {
            this.endAuthAttempt();
            send(code);
        };
        this.authPending = true;
        verifyCrazyGamesToken(token)
            .then((cg) => {
                if (!cg) {
                    fail('cginvalid');
                    return;
                }
                DBLogic.getCrazyGamesAccount(cg.userId, (name, err) => {
                    if (err) {
                        fail('servererror');
                        return;
                    }
                    if (name) {
                        // Signed in by CrazyGames: checkUser() skips the password
                        // (bans and "already logged in" still apply), as for a
                        // remember-me token.
                        this.name = name;
                        this.tokenVerifiedFor = name; // see handleLoginToken
                        this.authMethod = 'crazygames';
                        this.hash = '';
                        this.legacyHashes = null;
                        this.crazyGamesId = cg.userId;
                        this.loggedInDate = Date.now();
                        console.info('CrazyGames login: ' + name);
                        send('cgaccount', name);
                        DBLogic.loadUser(this);
                        return;
                    }
                    if (!create) {
                        fail('cgnotlinked');
                        return;
                    }
                    if (!allowGuestFrom(this.remoteIp())) {
                        fail('guestlimit');
                        return;
                    }
                    const newName = randomGuestName();
                    if (!GUEST_NAME_RE.test(newName)) {
                        fail('servererror');
                        return;
                    }
                    bcrypt.hash(crypto.randomBytes(32).toString('hex'), BCRYPT_SALT_ROUNDS, (err2, hash) => {
                        if (err2) {
                            fail('servererror');
                            return;
                        }
                        this.name = newName;
                        this.email = '';
                        this.isGuest = true;
                        this.hash = hash;
                        this.salt = '';
                        this.crazyGamesId = cg.userId; // linked by DBLogic.createUser
                        this.loggedInDate = Date.now();
                        console.info('CrazyGames account: ' + newName);
                        send('cgaccount', newName);
                        DBLogic.createUser(this);
                    });
                });
            })
            .catch((e) => {
                console.error('handleLoginCrazyGames: ' + (e && e.stack ? e.stack : e));
                fail('servererror');
            });
    }

    handleLinkCrazyGames(message) {
        if (!this.loadedUser || this.linkingCrazyGames) return;
        // A copied remember-me token must not be able to tie the account to
        // someone else's CrazyGames login (a permanent way back in).
        if (!this.requirePasswordSession('link a CrazyGames account', 'cglinkfail')) return;
        this.linkingCrazyGames = true;
        const send = (code) => this.connection.send([Types.UserMessages.UC_ERROR, code]);
        const name = this.name;
        verifyCrazyGamesToken(String(message[0]))
            .then((cg) => {
                if (!cg) {
                    this.linkingCrazyGames = false;
                    send('cginvalid');
                    return;
                }
                DBLogic.linkCrazyGames(cg.userId, name, (ok) => {
                    this.linkingCrazyGames = false;
                    if (ok) this.crazyGamesId = cg.userId;
                    console.info('CrazyGames link ' + name + ': ' + (ok ? 'done' : 'refused'));
                    send(ok ? 'cglinked' : 'cglinkfail');
                });
            })
            .catch((e) => {
                this.linkingCrazyGames = false;
                console.error('handleLinkCrazyGames: ' + (e && e.stack ? e.stack : e));
                send('cglinkfail');
            });
    }
}

export default CrazyGamesHandler;
