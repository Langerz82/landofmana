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

// Whether a name is taken, whatever its case: "Bob" can't be registered next to
// "bob" (or a differently-cased old record).
//
// The names are kept here in lower case, because looking for one in the database
// means reading them all, and every login with a made-up username asks. They are
// read once, and again every REFRESH_MS for what was changed in the database by
// hand. A name in here is only a hint: the database is asked whether it still
// exists, so deleted ones needn't be taken out.
//
// Only this process adds names, and says so with add().
const REFRESH_MS = 10 * 60 * 1000;

function put(byLower, name) {
    const lower = name.toLowerCase();
    const names = byLower.get(lower);
    if (names) names.add(name);
    else byLower.set(lower, new Set([name]));
}

export default class NameIndex {
    // has(name) and list() read the database.
    constructor(has, list) {
        this.has = has;
        this.list = list;
        this.byLower = null; // lower-case name -> the names it stands for
        this.reading = null; // the promise of byLower
        this.readAt = 0;
        this.added = new Set(); // since the last read began: it may miss them
    }

    async isTaken(name) {
        if (await this.has(name)) return true;
        const names = (await this._read()).get(name.toLowerCase());
        for (const other of names ? [...names] : []) {
            if (other !== name && (await this.has(other))) return true;
        }
        return false;
    }

    // A name that is, or is about to be, in the database.
    add(name) {
        this.added.add(name);
        if (this.byLower) put(this.byLower, name);
    }

    _read() {
        if (this.reading && Date.now() - this.readAt < REFRESH_MS) return this.reading;
        const added = (this.added = new Set());
        const reading = this.list().then((names) => {
            const byLower = new Map();
            for (const name of names) put(byLower, name);
            for (const name of added) put(byLower, name);
            this.byLower = byLower;
            return byLower;
        });
        this.reading = reading;
        this.readAt = Date.now();
        // Failed: whoever is waiting is told, and the next one tries again.
        reading.catch(() => {
            if (this.reading === reading) this.reading = null;
        });
        return reading;
    }
}
