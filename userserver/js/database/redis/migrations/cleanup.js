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

import { client } from './deps.js';
import { migrateLegacyBans } from './bans.js';

// Sets malformed skills (any count but 7) back to zero. Not called by anything.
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
                        client.hset(key, 'skills', '0,0,0,0,0,0,0');
                    }
                });
            }
        }
    });
}

export function removeOldValues() {
    client.del('b:bans');
    client.del('s:auction');
    client.del('l:looks');

    // Moved into us:userbans, not deleted: migrateLegacyBans() deletes each
    // per-world set (b:bans-*) once its bans are saved.
    migrateLegacyBans(() => {});

    client.scanKeys('s:auction-*', (err, keys) => {
        if (err) return console.log(err);

        for (const key of keys) {
            client.del(key);
        }
    });

    client.scanKeys('l:looks-*', (err, keys) => {
        if (err) return console.log(err);

        for (const key of keys) {
            client.del(key);
        }
    });

    client.scanKeys('p:*', (err2, keys2) => {
        if (err2) return console.log(err2);

        for (let i = 0, len = keys2.length; i < len; i++) {
            const key = keys2[i];
            console.info(key);
            // ("completeQuests" itself is live data: only "completeQuests2"
            // goes)
            if (key.startsWith('p:')) {
                client.hdel(key, 'completeQuests2');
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
                    client.sadd('player', pName);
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
                client.sadd('player', playerName);
            }
        }
    });
}
