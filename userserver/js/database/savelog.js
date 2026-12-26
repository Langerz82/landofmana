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
// A log file of the saves that failed (failedsaves.js), one entry each. This one
// is the same for every database: an entry is the DatabaseLogic calls that make
// the save, with their data as JSON. A database can add a log of its own, with
// commands that can be run on it: a subclass with its own header() and
// entriesFor() (redis/redissavelog.js).
//
// A log only offers what is still worth running. Once something is saved after
// all, its older entries are commented out: they would put old data back. The
// file is read again each time it is changed, so it can be edited or deleted
// while the server runs.

import fs from 'fs';
import path from 'path';

const now = () => new Date().toISOString();
const oneLine = (err) => String(err).replace(/\s+/g, ' ').slice(0, 300);
// "### 12 [account alice, character Hero] ..."
const TITLE = /^### (\d+) \[(.*?)\]/;
const idOf = (entry) => Number(TITLE.exec(entry)?.[1] || 0);
const namesOf = (entry) => (TITLE.exec(entry)?.[2] || '').split(', ').filter(Boolean);
const linesOf = (entry) => entry.split(/\r?\n/).filter((line) => line && !line.startsWith('#'));

// What every log's header says.
export const RULES = `\
#   - Store them while that player is not in the game. For auctions, guilds, prices
#     and bans: while the gameserver is stopped. It holds these in memory, and
#     its next save would overwrite them.
#   - In the order they are in here.
#   - Delete the entries you have stored, here and from the other failed_saves log
#     (an entry has the same number in both).
#   - Entries that start with # throughout are only here for reference. Newer data
#     has been saved since, and they would put the older data back.
`;

export default class SaveLog {
    constructor(file) {
        this.file = file;
        this.fileName = path.basename(file);
        // The names in the file that still need running, so that a successful
        // save doesn't have to read it.
        this.waiting = new Set();
        this._try(() => this._findWaiting(this._read()));
    }

    // --- what a database's own log does differently
    header() {
        return `\
# Saves the database didn't take, whichever database it is: each line is a call of
# DatabaseLogic (js/database/databaselogic.js) and its arguments as JSON.
#
# To store them, type at the userserver's "Command:" prompt:
#   failedsaves          lists them
#   failedsaves run 3    stores number 3, and removes it from the logs
#   failedsaves run all  stores all that can be stored now
#
${RULES}
`;
    }

    // The entries of a save: [{ names, lines }].
    entriesFor({ parts, logic }) {
        return [{
            names: parts.map((part) => part.name),
            lines: logic().map(([method, ...args]) => method + ' ' + JSON.stringify(args))
        }];
    }

    // --- used by failedsaves.js
    // id: the entry's number, the same in every log.
    record(id, save, why) {
        this._try(() => {
            for (const { names, lines } of this.entriesFor(save)) {
                if (!save.once && names.every((name) => this.waiting.has(name))) {
                    const same = (e) => namesOf(e).join() === names.join() && linesOf(e).length > 0;
                    const entries = this._read();
                    // the same save, tried again
                    if (entries.some((e) => same(e) && linesOf(e).join('\n') === lines.join('\n'))) continue;
                    this._write(entries.filter((e) => !same(e))); // this one is newer
                }
                if (!fs.existsSync(this.file)) fs.writeFileSync(this.file, this.header());
                fs.appendFileSync(
                    this.file,
                    '### ' + id + ' [' + names.join(', ') + '] ' + now() + ' not saved: ' + oneLine(why) + '\n' +
                        (save.once
                            ? '# Store this only once: it adds to what is there. If the connection was lost, it may\n' +
                              '# have been stored already.\n'
                            : '') +
                        lines.join('\n') + '\n\n'
                );
                for (const name of names) this.waiting.add(name);
            }
        });
    }

    saved(save) {
        if (save.once || !save.parts.some((part) => this.waiting.has(part.name))) return;
        this._try(() => {
            for (const { names, lines } of this.entriesFor(save)) {
                this._outdate(names, 'newer data has been saved', (e) => linesOf(e).join('\n') === lines.join('\n'));
            }
        });
    }

    // Entry `id` has been stored by hand; older ones of the same names are out of
    // date.
    stored(id, names) {
        this._try(() => {
            this._write(this._read().filter((entry) => idOf(entry) !== id));
            this._outdate(names, 'newer data has been saved', () => false, id);
        });
    }

    // What still needs storing, in order: [{ id, names, title, calls }], where
    // calls is [[method, args], ...], or null if it can't be read.
    waitingEntries() {
        const parse = (line) => {
            const [, method, args] = /^(\w+) (.*)$/.exec(line);
            return [method, JSON.parse(args)];
        };
        return this._read().filter((e) => idOf(e) > 0 && linesOf(e).length > 0).map((entry) => {
            let calls = null;
            try {
                calls = linesOf(entry).map(parse);
            } catch (err) {
                // edited by hand
            }
            return { id: idOf(entry), names: namesOf(entry), title: entry.split(/\r?\n/, 1)[0].slice(4), calls };
        });
    }

    // The highest number in the file, also of entries that are commented out.
    lastId() {
        let last = 0;
        this._try(() => (last = Math.max(0, ...this._read().map(idOf))));
        return last;
    }

    // The data is gone on purpose: running its entries would bring it back.
    drop(names, why) {
        if (names.some((name) => this.waiting.has(name))) this._try(() => this._outdate(names, why, () => false));
    }

    // Comments out the entries with any of these names, or removes those that
    // isSame() says are the very save that has now been stored. before: only
    // entries with a lower number.
    _outdate(names, why, isSame, before = Infinity) {
        const entries = this._read().map((entry) => {
            const lines = linesOf(entry);
            const about = namesOf(entry).filter((name) => names.includes(name));
            if (lines.length === 0 || about.length === 0 || idOf(entry) >= before) return entry;
            if (isSame(entry)) return '';
            const [title, ...rest] = entry.trimEnd().split(/\r?\n/);
            return [title, '# NOT NEEDED ANY MORE (' + now() + '), ' + about.join(', ') + ': ' + why + '.',
                ...rest.map((line) => (line.startsWith('#') ? line : '# ' + line))].join('\n') + '\n\n';
        });
        this._write(entries);
    }

    // The header, then one string per entry.
    _read() {
        try {
            return fs.readFileSync(this.file, 'utf8').split(/^(?=### \d+ \[)/m);
        } catch (err) {
            if (err.code === 'ENOENT') return [];
            throw err;
        }
    }

    _write(entries) {
        if (entries.length > 0) fs.writeFileSync(this.file, entries.join(''));
        this._findWaiting(entries);
    }

    _findWaiting(entries) {
        this.waiting = new Set(entries.filter((e) => linesOf(e).length > 0).flatMap(namesOf));
    }

    // The game goes on if the file can't be read or written.
    _try(work) {
        try {
            work();
        } catch (err) {
            console.error(this.fileName + ' could not be written: ' + err);
        }
    }
}
