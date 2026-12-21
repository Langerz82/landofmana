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

// The interactive server console (stdin). Each line is run as a command
// (see commands.js); lines are ignored once shutdown has started.

import readlineModule from 'readline';
import { runCommand } from './commands.js';

export function startConsole(lifecycle, getWorld) {
    const readline = readlineModule.createInterface({
        input: process.stdin,
        output: process.stdout
    });

    // readline puts the terminal in raw mode, so Ctrl+C arrives as a
    // keypress rather than a signal on every platform; forward it.
    readline.on('SIGINT', function () {
        process.emit('SIGINT');
    });

    let consoleClosed = false;
    readline.on('close', () => (consoleClosed = true));
    readline.setPrompt('Command:');
    readline.on('line', function (line) {
        if (!lifecycle.isRunning) return;
        runCommand(line, {
            get world() {
                return getWorld();
            },
            closeServer: () => lifecycle.closeServer(),
            saveServer: () => lifecycle.saveServer()
        });
        if (lifecycle.isRunning && !consoleClosed) readline.prompt();
    });
    readline.prompt();
    lifecycle.onShutdown(() => readline.close());
    return readline;
}
