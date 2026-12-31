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

// Process lifecycle: saving, graceful shutdown and signals.
//
// closeServer() asks every gameserver to save (UW_WORLD_SAVE), waits until
// their data is in the database, tells them to close (UW_WORLD_CLOSE), waits
// for them to disconnect, then exits. Each wait has a time limit, so a stalled
// save or gameserver can't keep the process alive.

import { worldHandlers } from '../core/context.js';
import { RESTART_EXIT_CODE, canRestart } from '../../shared/server/restart.js';

// Give up waiting for the gameservers' saves after this long.
const SAVE_TIMEOUT_MS = 60 * 1000;
// After UW_WORLD_CLOSE, wait at most this long for them to disconnect.
const CLOSE_TIMEOUT_MS = 10 * 1000;
// Forces the exit if anything in the save/close chain stalls; a little past
// the longest the normal path can take.
const FORCE_EXIT_MS = SAVE_TIMEOUT_MS + CLOSE_TIMEOUT_MS + 5000;
const SAVE_POLL_MS = 500;
const CLOSE_POLL_MS = 250;
// A moment for the last log lines to reach console.log.
const EXIT_FLUSH_MS = 500;
// restart(): the writes under way get at least this long, and at most.
const RESTART_MIN_MS = 1000;
const RESTART_MAX_MS = 10 * 1000;

// SIGHUP: the terminal closed (tmux kill-session, the Windows console window).
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGQUIT', 'SIGHUP'];

// Only gameservers that passed the password check have a world to save;
// a half-connected one would never answer and hold shutdown to the timeout.
function activeWorldHandlers() {
    return worldHandlers.filter((wh) => wh.game_server && wh.world);
}

export default class Lifecycle {
    constructor() {
        this.isRunning = true;
        this._shutdownHooks = [];
    }

    // Runs when shutdown starts (e.g. closing the console).
    onShutdown(fn) {
        this._shutdownHooks.push(fn);
    }

    installProcessHandlers() {
        for (const signal of SIGNALS) {
            process.on(signal, () => this.closeServer());
        }
        process.on('uncaughtException', (e) => {
            console.error('uncaughtException: ' + ((e && e.stack) || e));
            this.restart();
        });
        // The database code (database/redis/) is async: an error thrown inside
        // it rejects a promise nobody waits on. Log it like an uncaught
        // exception instead of letting Node stop the server.
        process.on('unhandledRejection', (e) => {
            console.error('unhandledRejection: ' + ((e && e.stack) || e));
        });
    }

    // After an error nobody caught, whatever it interrupted may be half done: stop, to be
    // started afresh. Not when nothing would start the server again: carrying on is
    // better than that.
    //
    // The gameservers aren't told to close: they keep their players in game, and what
    // they send meanwhile, until this server is back (gameserver app/bootstrap.js
    // connectToUserServer()).
    restart() {
        if (!this.isRunning || !canRestart()) return;
        console.error('Restarting after the error above.');
        this.isRunning = false;
        for (const hook of this._shutdownHooks) hook();
        const startedAt = Date.now();
        setInterval(() => {
            const waited = Date.now() - startedAt;
            const written = worldHandlers.every((wh) => !wh.pendingWrites || wh.pendingWrites.size === 0);
            if (waited < RESTART_MIN_MS || (!written && waited < RESTART_MAX_MS)) return;
            process.exit(RESTART_EXIT_CODE);
        }, CLOSE_POLL_MS);
    }

    // Asks every gameserver to save (console "save", and shutdown -- closing:
    // the gameservers then stop play, so nothing changes after this save).
    saveServer(closing = false) {
        console.log('saving server!');
        for (const wh of activeWorldHandlers()) {
            wh.sendWorldSave(closing);
        }
    }

    // A signal, or the console's quit command.
    closeServer() {
        if (!this.isRunning) {
            console.info('closeServer: already shutting down, please wait...');
            return;
        }
        this.isRunning = false;
        setTimeout(() => {
            console.error('closeServer: shutdown did not finish in time -- forcing exit.');
            process.exit(1);
        }, FORCE_EXIT_MS).unref();
        console.info(
            'Shutting down: saving ' + activeWorldHandlers().length +
                ' gameserver(s), then closing them.'
        );
        for (const hook of this._shutdownHooks) hook();
        this.saveServer(true);
        this._waitForSaves();
    }

    _waitForSaves() {
        const deadline = Date.now() + SAVE_TIMEOUT_MS;
        const poll = setInterval(() => {
            const allSaved = activeWorldHandlers().every((wh) => wh.savedWorldState());
            if (!allSaved && Date.now() <= deadline) return;
            clearInterval(poll);
            if (allSaved) {
                console.info('All worlds saved -- telling the gameservers to close.');
            } else {
                console.error(
                    'closeServer: timed out after ' + SAVE_TIMEOUT_MS / 1000 +
                        's waiting for saves to finish -- closing the gameservers anyway.'
                );
            }
            for (const wh of activeWorldHandlers()) {
                // One failed send must not stop the rest of the shutdown.
                try {
                    wh.sendWorldClose();
                } catch (e) {
                    console.error('sendWorldClose failed: ' + ((e && e.stack) || e));
                }
            }
            this._waitForWorldsToClose();
        }, SAVE_POLL_MS);
    }

    // Each gameserver disconnects as it exits, which removes it from
    // worldHandlers. Exit once they've all gone, or after a timeout.
    _waitForWorldsToClose() {
        const deadline = Date.now() + CLOSE_TIMEOUT_MS;
        const poll = setInterval(() => {
            const left = activeWorldHandlers().length;
            if (left > 0 && Date.now() <= deadline) return;
            clearInterval(poll);
            if (left > 0) {
                console.warn(left + ' gameserver(s) did not disconnect in time -- exiting anyway.');
            } else {
                console.info('All gameservers closed -- userserver exiting.');
            }
            setTimeout(() => process.exit(0), EXIT_FLUSH_MS);
        }, CLOSE_POLL_MS);
    }
}
