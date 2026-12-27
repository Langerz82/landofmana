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

// movetostart (console command, console/commands.js): puts every character back
// at the start of the world.

import { mapCodec } from '../../storageformat.js';
import { client } from './deps.js';

// The same as a character that was just created (world/playerloading.js
// newPlayerInfo()): no usable position, so the gameserver puts them on its
// start map (its config.json "start_map").
const NO_POSITION = mapCodec.write({ mapIndex: 0, x: 0, y: 0, orientation: 0 });

// Clears where every character left the world. Only their position changes.
// Meant for console use with no one online: a player in game is saved back
// where they are.
//
// `callback(err, count)` fires once every character has been tried; err is the
// first error, if any.
export function moveAllToStart(callback) {
    client.scanKeys('p:*', async (err, keys) => {
        if (err) return callback(err);
        let firstError = null;
        let moved = 0;
        for (const pKey of keys) {
            try {
                await client.hset(pKey, 'map', NO_POSITION);
                moved++;
            } catch (err2) {
                console.error('moveAllToStart: failed for ' + pKey + ': ' + err2);
                firstError = firstError || err2;
            }
        }
        console.info('moveAllToStart: moved ' + moved + ' of ' + keys.length + ' character(s).');
        callback(firstError, moved);
    });
}
