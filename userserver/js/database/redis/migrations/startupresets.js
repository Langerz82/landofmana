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

// Startup steps that take something from every player (quests.js, xplevels.js), for
// saved data from before a change it doesn't fit. Each runs once, and has a Redis key
// that says so:
//   "true"       run at this start, then set to its done value
//   not set      an old server, updated: run. Otherwise there is nothing to do (a new
//                server), or it was done long ago (a database copied or restored
//                without its migrations:* keys): only set to the done value
//   anything else   done, skip

import { expsCodec } from '../../storageformat.js';
import { client } from './deps.js';
import { to } from '../redisclient.js';

const BATCH = 500;

// Whether the characters were last saved by a server from before the readable
// storage format (readableformat.js), which is newer than all of these resets: a
// server that has it has done them. Their XP tells: every save writes it, and no
// migration does before that conversion, which runs after the resets.
// (So it can't tell for a change made after that: renaming a key no longer has every
// server run it again. Set the key to "true" on each one instead.)
// One in the new format is enough for a no: a character that can't be converted
// stays in the old one for good.
export async function isFromOldServer() {
    const keys = await client.scanKeys('p:*');
    let found = false;
    for (let i = 0; i < keys.length; i += BATCH) {
        const saved = await Promise.all(keys.slice(i, i + BATCH).map((key) => client.hget(key, 'exps')));
        for (const exps of saved) {
            if (!exps) continue;
            if (expsCodec.isStored(exps)) return false;
            found = true;
        }
    }
    return found;
}

// reset(callback(err)): the step itself. If it fails the key is left as it was, so it
// is tried again at the next start. callback(err) once all is done.
export function onceAtStartup(key, doneValue, reset, callback) {
    const run = async () => {
        const value = await client.get(key);
        if (value !== null && value !== 'true') {
            console.info(key + ' is ' + value + ': skipped.');
            return;
        }
        if (value === 'true' || (await isFromOldServer())) {
            console.info(key + (value === 'true' ? ' is true' : ' is not set, and the data is from an old server') + ': running it (once).');
            await new Promise((resolve, reject) => reset((err) => (err ? reject(err) : resolve())));
        } else {
            console.info(key + ' is not set, but the data is not from an old server: skipped, nothing is reset.');
        }
        await client.set(key, doneValue);
    };
    to(run()).then(([err]) => {
        if (err) console.error(key + ': failed, will be tried again at the next start: ' + ((err && err.stack) || err));
        if (callback) callback(err || null);
    });
}
