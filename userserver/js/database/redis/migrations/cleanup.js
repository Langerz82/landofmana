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

// Bulk key housekeeping: replaceSkills (manual, disabled), removeOldValues and
// insertMissingPlayerKeys (startup, only with config remove_old_values: 1),
// createPlayerKeys.

import { fire } from '../redisclient.js';
import { client } from './deps.js';
import { migrateLegacyBans } from './bans.js';

// FIX: `let j` was redeclared to 0 at the top of every outer-loop
// iteration, so `keys[j++]` inside the async hget() callback always
// resolved to `keys[0]` -- whichever player's callback happened to
// fire, this reset keys[0]'s "skills" field, not the current key's.
// Redis reply callbacks don't necessarily fire back in the same order
// the requests were issued, so this wasn't even consistently "reset
// the first player" -- it was reset-whoever's-callback-won-the-race,
// every time, for every matching key. Using the already-captured
// `key` (this iteration's own closure variable, not a shared/reset
// counter re-deriving an index into `keys`) fixes that -- each
// callback now always resets the same key it was looked up from.
// Also restored the `count !== 7` guard (previously commented out,
// and shadowing the outer loop's own `len` under the same name):
// without it this unconditionally wipes every matching player's
// skills back to zero on every run, not just the malformed ones this
// migration exists to repair. Still unused (see the commented-out
// call site in the constructor above) -- left disabled; this just
// corrects the bug for whenever it's actually needed again.
export function replaceSkills() {
    client.scanKeys('p:*', (err, keys) => {
        if (err) return console.log(err);

        for (let i = 0, len = keys.length; i < len; i++) {
            const key = keys[i];
            console.info(key);
            if (key.startsWith('p:')) {
                client.hget(key, 'skills', (err, data) => {
                    if (err || !data) return;
                    const count = data.split(',').length;
                    if (count !== 7) {
                        fire(client.hset(key, 'skills', '0,0,0,0,0,0,0'));
                    }
                });
            }
        }
    });
}

export function removeOldValues() {
    fire(client.del('b:bans'));
    fire(client.del('s:auction'));
    fire(client.del('l:looks'));

    // FIX: the old per-world ban sets (b:bans-*) used to be deleted here,
    // at startup -- but they're only moved into us:userbans by
    // migrateLegacyBans(), which otherwise first runs when a gameserver
    // loads bans, so those bans were lost. Move them now instead;
    // migrateLegacyBans() deletes each set once its bans are saved.
    migrateLegacyBans(() => {});

    client.scanKeys('s:auction-*', (err, keys) => {
        if (err) return console.log(err);

        for (const key of keys) {
            fire(client.del(key));
        }
    });

    client.scanKeys('l:looks-*', (err, keys) => {
        if (err) return console.log(err);

        for (const key of keys) {
            fire(client.del(key));
        }
    });

    client.scanKeys('p:*', (err2, keys2) => {
        if (err2) return console.log(err2);

        for (let i = 0, len = keys2.length; i < len; i++) {
            const key = keys2[i];
            console.info(key);
            // FIX: this also deleted "completeQuests" -- a live field (every
            // player's completed quests, saved by savePlayerInfo()), so every
            // startup with remove_old_values on wiped them. Only the old
            // "completeQuests2" field goes now.
            if (key.startsWith('p:')) {
                fire(client.hdel(key, 'completeQuests2'));
            }
        }
    });
}

export function insertMissingPlayerKeys() {
    client.scanKeys('p:*', (err, keys) => {
        if (err) return console.log(err);

        client.smembers('player', (err3, reply) => {
            if (err3) return console.log(err3);
            for (let pName of keys) {
                pName = pName.substr(2);
                if (!reply.includes(pName)) {
                    fire(client.sadd('player', pName));
                }
            }
        });
    });
}

export function createPlayerKeys() {
    client.scanKeys('p:*', (err, arr) => {
        if (err) return console.log(err);
        for (const rec of arr) {
            console.info('rec=' + rec);
            const playerName = rec.substr(2);
            if (playerName.length > 0) {
                fire(client.sadd('player', playerName));
            }
        }
    });
}
