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

// Legacy ban records -> the current ban format (on first ban load).

import { fire } from '../redisclient.js';
import { client, bans } from './deps.js';

// One-time fold of the old per-gameserver ban sets (b:bans-<worldKey>)
// into the shared us:userbans hash, then deletes them. If the same user is in
// more than one old set, whichever set is merged last wins. Re-running is
// harmless (HSET just rewrites the same values), so a second gameserver
// racing this on startup is fine. Moved here from redis.js; BANS_KEY/
// parseBanRecords are handed in via initMigrations() (they're shared with
// redis.js's live loadBans()/saveBans()), same as playerGoldMax.
export let legacyBansMigrated = false;

export function migrateLegacyBans(callback) {
    if (legacyBansMigrated) return callback();

    client.scanKeys('b:bans-*', (err, keys) => {
        if (err || !keys || keys.length === 0) {
            legacyBansMigrated = !err;
            return callback();
        }
        let pending = keys.length;
        const done = function () {
            if (--pending === 0) {
                legacyBansMigrated = true;
                callback();
            }
        };
        for (const oldKey of keys) {
            client.smembers(oldKey, (err2, members) => {
                const args = err2 ? [] : bans.parseBanRecords(members);
                const finish = function (err3) {
                    if (err3) {
                        console.warn('migrateLegacyBans ' + oldKey + ': ' + err3);
                    } else {
                        console.info('migrateLegacyBans: merged ' + oldKey);
                        fire(client.del(oldKey));
                    }
                    done();
                };
                if (err2) return finish(err2);
                if (args.length === 0) return finish(null);
                client.hset(bans.BANS_KEY, ...args, (e, r) => {
                    finish(e, r);
                });
            });
        }
    });
}
