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
// The log of failed saves (../savelog.js) for Redis: redis-cli commands, ready to
// run. Where a save has several parts, each is an entry of its own, so that one
// can still be run when newer data has made another out of date.

import SaveLog, { RULES } from '../savelog.js';
import { flattenArgs } from './redisclient.js';

// One argument as redis-cli reads it. In '...' only \' is special, which keeps
// JSON readable; "..." takes \xHH, for anything that isn't plain text.
function quoteArg(arg) {
    const s = String(arg);
    if (/^[\w:.,-]+$/.test(s)) return s;
    if (/^[\x20-\x7e]*$/.test(s) && !s.includes('\\')) return "'" + s.replaceAll("'", "\\'") + "'";
    let out = '';
    for (const byte of Buffer.from(s)) {
        const c = String.fromCharCode(byte);
        if (c === '"' || c === '\\') out += '\\' + c;
        else out += byte >= 0x20 && byte <= 0x7e ? c : '\\x' + byte.toString(16).padStart(2, '0');
    }
    return '"' + out + '"';
}

export default class RedisSaveLog extends SaveLog {
    // commandsOf(calls): the Redis commands of db.batch() calls (redis.js).
    constructor(file, config, commandsOf) {
        super(file);
        this.config = config;
        this.commandsOf = commandsOf;
    }

    header() {
        const cli = 'redis-cli -h ' + (this.config.redis_host || '127.0.0.1') +
            ' -p ' + (this.config.redis_port || 6379) + ' -a PASSWORD';
        return `\
# Saves the database didn't take, as redis-cli commands to run by hand.
#
#   Linux:    grep -v '^#' ${this.fileName} | ${cli}
#   Windows:  findstr /v /b "#" ${this.fileName} | ${cli}
#
# or copy only the entries you want to a file of their own, and run that. The
# userserver's "failedsaves" command does the same without redis-cli.
#
${RULES}
`;
    }

    entriesFor({ parts }) {
        return parts.map(({ name, stored }) => ({ names: [name], lines: this.commandLines(stored()) }));
    }

    commandLines(calls) {
        const lines = [];
        for (const [name, ...args] of this.commandsOf(calls)) {
            try {
                lines.push([name.toUpperCase(), ...flattenArgs(name, args).map(quoteArg)].join(' '));
            } catch (err) {
                // a missing value: a MULTI leaves the command out as well
            }
        }
        return lines;
    }
}
