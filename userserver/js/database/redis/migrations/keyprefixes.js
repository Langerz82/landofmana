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

// s:auction-*/l:looks-* -> gs:auction-*/gs:looks-* key renames. Startup.

import { to } from '../redisclient.js';
import { client, bans } from './deps.js';

// One-time rename of the per-world auction/looks keys to the gameserver
// ("gs:") prefix:
//   s:auction-<world_key> -> gs:auction-<world_key>
//   l:looks-<world_key>   -> gs:looks-<world_key>
// and of the shared ban hash to the userserver ("us:") prefix, if one was
// ever written under its earlier name:
//   b:userbans            -> us:userbans
// Uses RENAMENX, so a key is only moved if its new name doesn't exist yet --
// existing gs: data is never overwritten (a clash is logged and the old key
// left in place to sort out by hand). Once everything has been moved there
// are no old keys left to find, so every later startup is a no-op.
//
// Must finish before removeOldValues() runs (it deletes every s:auction-*
// and l:looks-* key) -- see the DatabaseHandler constructor in redis.js.
export function migrateKeyPrefixes(callback) {
    const renames = [
        ['s:auction-', 'gs:auction-'],
        ['l:looks-', 'gs:looks-']
    ];
    let pending = renames.length + 1;
    let firstError = null;
    const done = function (err) {
        if (err && !firstError) firstError = err;
        if (--pending === 0 && callback) callback(firstError);
    };

    // Single key, no scan needed. "ERR no such key" just means there's no
    // b:userbans to move -- the normal case.
    const oldBansKey = 'b:userbans';
    to(client.renamenx(oldBansKey, bans.BANS_KEY)).then(([err, reply]) => {
        if (err) {
            if (/no such key/i.test(String(err))) return done(null);
            console.error(
                'migrateKeyPrefixes: ' + oldBansKey + ' -> ' + bans.BANS_KEY + ' failed: ' + err
            );
            return done(err);
        }
        if (reply === 1) {
            console.info('migrateKeyPrefixes: renamed ' + oldBansKey + ' -> ' + bans.BANS_KEY);
        } else {
            console.warn(
                'migrateKeyPrefixes: ' + bans.BANS_KEY + ' already exists -- left ' +
                    oldBansKey + ' in place.'
            );
        }
        done(null);
    });

    for (const [oldPrefix, newPrefix] of renames) {
        to(client.scanKeys(oldPrefix + '*')).then(([err, keys]) => {
            if (err) {
                console.error('migrateKeyPrefixes: scan ' + oldPrefix + '* failed: ' + err);
                return done(err);
            }
            if (!keys || keys.length === 0) return done(null);

            let left = keys.length;
            let scanError = null;
            for (const oldKey of keys) {
                const newKey = newPrefix + oldKey.substring(oldPrefix.length);
                to(client.renamenx(oldKey, newKey)).then(([err2, reply]) => {
                    if (err2) {
                        console.error(
                            'migrateKeyPrefixes: ' + oldKey + ' -> ' + newKey + ' failed: ' + err2
                        );
                        scanError = scanError || err2;
                    } else if (reply === 1) {
                        console.info('migrateKeyPrefixes: renamed ' + oldKey + ' -> ' + newKey);
                    } else {
                        console.warn(
                            'migrateKeyPrefixes: ' + newKey + ' already exists -- left ' +
                                oldKey + ' in place.'
                        );
                    }
                    if (--left === 0) done(scanError);
                });
            }
        });
    }
}
