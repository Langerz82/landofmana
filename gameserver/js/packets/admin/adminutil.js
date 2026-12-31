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

// Helpers shared by the admin command files (packets/admincommands.js,
// packets/admin/*.js).

export const SPAWN_USAGE =
    'Usage: /spawn <type> <kindId> [name="..."] [level=N] [o=u|d|l|r] [boss=N (mob only)] [spawndelay=N (seconds, mob and node)] [weapon=any|axe|hammer (node only)]';

export const ADDAREA_USAGE =
    'Usage: /addarea mob <w> <h> count=N include=1,5 [level=N or N-N kindweight= levelweight= bonus=N boss=N spawndelay=N] | ' +
    '/addarea entity <w> <h> kind=N count=N [type=node level=N name= weapon= sprite= apart=N] -- both: anchor=center|topleft elipse=1';

export const DELAREA_USAGE = 'Usage: /delarea mob|entity [id] -- no id lists the areas you are standing in';

export const ADDQUEST_USAGE =
    'Usage: /addquest kill <mobKind> <count> | get <mobKind> <lootKind> <count> [chance=N] | use <nodeKind> <count> -- options name="...", gold=N, exp=N, level=N or level=N-M';

export function parseArgs(text) {
    const positional = [];
    const options = [];
    const re = /(\S+?)=(?:"([^"]*)"|'([^']*)'|(\S*))|"([^"]*)"|(\S+)/g;
    let m;
    while ((m = re.exec(text)) !== null) {
        if (m[1] !== undefined) {
            const value =
                m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4];
            if (/^["']/.test(value))
                return { error: 'Unclosed quote in ' + m[0] };
            options.push([m[1], value.trim()]);
        } else {
            const word = m[5] !== undefined ? m[5] : m[6];
            if (/["']/.test(word.charAt(0)) && m[5] === undefined)
                return { error: 'Unclosed quote in ' + word };
            positional.push(word);
        }
    }
    return { positional, options };
}
