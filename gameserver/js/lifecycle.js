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
// States move one way: RUNNING -> SAVING (closeServer: save, then wait for it)
// -> EXITING (safeExit: disconnect and exit). safeExit can also be reached
// straight from RUNNING (the userserver's UW_WORLD_CLOSE) or from SAVING
// (losing the userserver mid-save, when the save can no longer finish).

import Scheduler from './scheduler.js';

export const State = Object.freeze({
    RUNNING: 'running',
    SAVING: 'saving',
    EXITING: 'exiting'
});

const SAVE_POLL_MS = 500;
// A save that never completes (userserver gone, a lost reply) must not leave
// the process running forever with no console.
const SAVE_TIMEOUT_MS = 60 * 1000;
// Lets the disconnect packet flush before process.exit() cuts the socket.
const EXIT_FLUSH_MS = 200;

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGQUIT', 'SIGHUP'];

export default class Lifecycle {
    constructor() {
        this.state = State.RUNNING;
        this.server = null;
        this.world = null;
        // Set once the link to the userserver is up (bootstrap.js).
        this.userHandler = null;
        this._shutdownHooks = [];
    }

    get isRunning() {
        return this.state === State.RUNNING;
    }

    attach(server, world) {
        this.server = server;
        this.world = world;
    }

    // Runs when a local shutdown starts (e.g. closing the console).
    onShutdown(fn) {
        this._shutdownHooks.push(fn);
    }

    installProcessHandlers() {
        for (const signal of SIGNALS) {
            process.on(signal, () => this.closeServer());
        }
        process.on('uncaughtException', (e) => {
            console.error('uncaughtException: ' + e.stack);
        });
    }

    saveServer() {
        console.info('Lifecycle - saveServer!');
        if (this.world && this.userHandler) {
            this.world.userHandler = this.userHandler;
            this.world.save();
            return true;
        }
        console.warn('Lifecycle - saveServer: user server not connected, nothing saved.');
        return false;
    }

    // Local shutdown (signal or the console's quit command): save, wait for
    // the save to finish, then exit.
    closeServer() {
        // A second signal, or UW_WORLD_CLOSE arriving while a local shutdown
        // is already saving, must not start another one.
        if (!this.isRunning) {
            console.info('Lifecycle - closeServer: already shutting down, please wait...');
            return;
        }
        console.info('Lifecycle - closeServer!');
        this.state = State.SAVING;
        setTimeout(() => {
            console.error('Lifecycle - closeServer: saving did not finish in 60s -- forcing exit.');
            process.exit(1);
        }, SAVE_TIMEOUT_MS).unref();
        const saving = this.saveServer();
        for (const hook of this._shutdownHooks) hook();
        if (!saving) process.exit(1);
        this._exitWhenSaved();
    }

    _exitWhenSaved() {
        const poll = () => {
            if (this.world.isSaved()) {
                this.safeExit();
                return;
            }
            Scheduler.schedule(poll, SAVE_POLL_MS);
        };
        Scheduler.schedule(poll, SAVE_POLL_MS);
    }

    // Disconnects and exits. Whichever caller gets here first wins.
    safeExit(code) {
        if (this.state === State.EXITING) return;
        this.state = State.EXITING;
        // Disconnect explicitly so the userserver drops this world from its
        // list straight away, instead of only after its ping timeout.
        if (this.server.userConn) {
            this.server.userConn.disconnect();
        }
        this.server.close();
        Scheduler.schedule(function () {
            process.exit(code || 0);
        }, EXIT_FLUSH_MS);
    }
}
