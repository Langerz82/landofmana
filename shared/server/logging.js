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

// Console/log-file setup shared by both servers.
//
// teeConsoleToFile(): every console.log/info/warn/error line is redacted
// (redact.js) and written to the given file, and ALSO passed through to the
// real console method, which keeps output visible in the terminal/tmux pane and
// in a debugger attached with --inspect. When nothing was redacted the original
// args are passed through untouched, so the inspector still gets real objects.
//
// Only this process writes the file: the launch scripts must not also redirect
// stdout into it (two writers on one file garble it).
//
// Levels: console.debug() is for the routine steps -- a map change, a save, a player
// put on a map -- and is only shown with "log_level": "debug" (setLogLevel()). All
// the others always are. Every packet and what is in it is something else again:
// "debug": 1 in config.json.

import util from 'util';
import LogFile from './logfile.js';
import { redact } from './redact.js';

// Terminal-gone errors. The tty this process writes to can disappear while it
// keeps running (tmux session killed, SSH dropped); every later console call
// then fails with one of these. Without an 'error' listener they'd become
// uncaught exceptions whose handler logs to the same dead tty again. The log
// file copy and the inspector still get every line.
const TTY_GONE_CODES = new Set(['EIO', 'EPIPE', 'ENOTCONN', 'EBADF']);

let showDebug = false;

// level: 'info' or 'debug'.
export function setLogLevel(level) {
    showDebug = level === 'debug';
}

// The file starts anew each time; that of the last run is in console.1.log.
export function teeConsoleToFile(filePath) {
    const terminalError = console.error.bind(console);
    const logFile = new LogFile(filePath, {
        fresh: true,
        // (not through console.error: that writes to the file)
        onError: (err) => terminalError('cannot write ' + filePath + ': ' + err.message)
    });

    const tee = (originalFn) => (...args) => {
        const line = util.format(...args);
        const safeLine = redact(line);
        logFile.write(safeLine + '\n');
        if (safeLine === line) originalFn(...args);
        else originalFn(safeLine);
    };

    console.log = tee(console.log.bind(console));
    console.info = tee(console.info.bind(console));
    console.warn = tee(console.warn.bind(console));
    console.error = tee(console.error.bind(console));
    const debug = tee(console.debug.bind(console));
    console.debug = (...args) => {
        if (showDebug) debug(...args);
    };

    for (const stream of [process.stdout, process.stderr, process.stdin]) {
        stream.on('error', (err) => {
            if (err && TTY_GONE_CODES.has(err.code)) return;
            throw err;
        });
    }

    return logFile;
}

// The `log` object used across the servers (log.info(...) etc.). Each method
// formats one value, prefixes it, and writes it through console (so it is
// teed/redacted like everything else).
export function createLog() {
    const line = (prefix, d) => prefix + ': ' + util.format(d) + '\n';
    return {
        log: (d) => console.info(line('LOG', d)),
        debug: (d) => console.debug(line('DEBUG', d)),
        info: (d) => console.info(line('INFO', d)),
        warn: (d) => console.warn(line('WARN', d)),
        error: (d) => console.error(line('ERROR', d))
    };
}
