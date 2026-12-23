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

// The client's console logger: log.error() always shows; log.info() and
// log.debug() (which includes every message sent and received) only when the
// config file has "debug": 1.

class Logger {
    constructor(level) {
        this.level = level;
        // The real level comes from the config file, which config.js fetches
        // -- after some modules have already logged during startup. Until
        // setLevel() is called, info/debug messages are held here (capped)
        // and then printed or dropped according to the level that arrives.
        // null once the level has been set.
        this.pending = [];
    }

    // Called by config.js once the config file has loaded: "debug" when its
    // "debug" key is set, else "error". Flushes anything held before then.
    setLevel(level) {
        this.level = level;
        const pending = this.pending;
        this.pending = null;
        if (pending) for (const [method, message] of pending) this[method](message);
    }

    // true if the message was held because the level isn't known yet.
    _hold(method, message) {
        if (!this.pending) return false;
        if (this.pending.length < Logger.PENDING_MAX) this.pending.push([method, message]);
        return true;
    }

    info(message) {
        if (this._hold('info', message)) return;
        if (this.level === 'debug' || this.level === 'info') console.info(message);
    }

    debug(message) {
        if (this._hold('debug', message)) return;
        if (this.level === 'debug') console.log(message);
    }

    error(message, stacktrace) {
        console.error(message);
        if (stacktrace === true) {
            console.error(new Error().stack);
            console.error('-----------------------------');
        }
    }
}

Logger.PENDING_MAX = 1000;

const log = new Logger('error');

export default log;
