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

// A log file that doesn't grow for ever. Once "chat.log" reaches maxBytes it
// becomes "chat.1.log", the old chat.1.log becomes chat.2.log and so on, and a new
// chat.log is started. `keep` old ones are kept.
//
// fresh: start a new file now, too (the log of the last run is then in .1).
//
// A log that can't be written must not take the server down: onError is told, what
// is logged meanwhile is lost, and it is tried again after RETRY_MS.

import fs from 'fs';
import path from 'path';

const MAX_BYTES = 10 * 1024 * 1024;
const RETRY_MS = 60 * 1000;

export default class LogFile {
    constructor(filePath, { maxBytes = MAX_BYTES, keep = 5, fresh = false, onError = () => {} } = {}) {
        this.filePath = filePath;
        this.maxBytes = maxBytes;
        this.keep = keep;
        this.onError = onError;
        this.stream = null;
        this.size = 0;
        this.retryAt = 0;
        this.waiting = null; // what is written while a new file is being started
        if (fresh && this._sizeOnDisk() > 0) this._shift();
        this._open();
    }

    write(text) {
        if (this.waiting) {
            this.waiting.push(text);
            return;
        }
        if (!this.stream) {
            if (Date.now() < this.retryAt) return;
            this._open();
        }
        if (this.size >= this.maxBytes) {
            this._rotate();
            this.waiting.push(text);
            return;
        }
        this.size += Buffer.byteLength(text);
        this.stream.write(text);
    }

    // The name of the nth old file.
    _old(n) {
        const { dir, name, ext } = path.parse(this.filePath);
        return path.join(dir, name + '.' + n + ext);
    }

    _sizeOnDisk() {
        try {
            return fs.statSync(this.filePath).size;
        } catch (err) {
            return 0; // not there yet
        }
    }

    _open() {
        this.size = this._sizeOnDisk();
        const stream = fs.createWriteStream(this.filePath, { flags: 'a' });
        this.stream = stream;
        stream.on('error', (err) => {
            // (while a new one is being started, that goes on: _rotate())
            if (this.stream === stream && !this.waiting) {
                this.stream = null;
                this.retryAt = Date.now() + RETRY_MS;
            }
            this.onError(err);
        });
    }

    // The file has to be closed before it can be renamed (on Windows), which takes
    // a moment.
    _rotate() {
        this.waiting = [];
        this.stream.once('close', () => {
            const shifted = this._shift();
            this._open();
            // It couldn't be renamed: go on with it for as long again, rather than
            // trying at every line.
            if (!shifted) this.size = 0;
            const waiting = this.waiting;
            this.waiting = null;
            for (const text of waiting) this.write(text);
        });
        this.stream.end();
    }

    // Makes every file one older; the oldest is written over.
    _shift() {
        for (let n = this.keep - 1; n >= 1; n--) {
            try {
                fs.renameSync(this._old(n), this._old(n + 1));
            } catch (err) {
                if (err.code !== 'ENOENT') this.onError(err);
            }
        }
        try {
            fs.renameSync(this.filePath, this._old(1));
            return true;
        } catch (err) {
            this.onError(err);
            return false;
        }
    }
}
