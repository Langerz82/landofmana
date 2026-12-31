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
// States move one way: RUNNING -> SAVING (closeServer: a confirmed save is in
// progress) -> EXITING (safeExit: disconnect and exit). safeExit can also be
// reached straight from RUNNING (the userserver's UW_WORLD_CLOSE) or from
// SAVING (losing the userserver mid-save, when the save can no longer finish).
//
// A local shutdown only exits once the userserver confirms the save reached
// the database: closeServer() sends WU_WORLD_SAVE_REQUEST, the userserver
// answers with its normal UW_WORLD_SAVE (UserServerLink.handleWorldSave ->
// saveServer()), waits for its database writes, then sends UW_WORLD_SAVED
// (handleWorldSaved()).

import Scheduler from '../core/scheduler.js';
import { RESTART_EXIT_CODE, canRestart } from '../../shared/server/restart.js';

export const State = Object.freeze({
    RUNNING: 'running',
    SAVING: 'saving',
    EXITING: 'exiting'
});

// A save that never completes (userserver gone, a lost reply) must not leave
// the process running forever with no console.
const SAVE_TIMEOUT_MS = 60 * 1000;
// The same when the userserver is the one shutting down: past the longest it
// can take itself (userserver app/lifecycle.js FORCE_EXIT_MS).
const REMOTE_CLOSE_TIMEOUT_MS = 90 * 1000;
// If the userserver hasn't started the requested save by then, it is too old to
// know WU_WORLD_SAVE_REQUEST: save unconfirmed.
const SAVE_REQUEST_FALLBACK_MS = 5 * 1000;
// Unconfirmed fallback: time for the save messages to go out before exiting.
const UNCONFIRMED_SAVE_WAIT_MS = 500;
// Lets the disconnect packet flush before process.exit() cuts the socket.
const EXIT_FLUSH_MS = 200;

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGQUIT', 'SIGHUP'];

export default class Lifecycle {
    constructor() {
        this.state = State.RUNNING;
        this.server = null;
        this.world = null;
        this.userServer = null;
        this._shutdownHooks = [];
        this._saveStarted = false;
        this.restarting = false; // stopping to be started again: see restart()
    }

    get isRunning() {
        return this.state === State.RUNNING;
    }

    attach(server, world, userServer) {
        this.server = server;
        this.world = world;
        this.userServer = userServer;
    }

    _userServerUp() {
        return !!this.userServer && this.userServer.isConnected();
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
            console.error('uncaughtException: ' + ((e && e.stack) || e));
            this.restart();
        });
    }

    // After an error nobody caught, whatever it interrupted may be half done: save
    // and stop, to be started afresh. Not when nothing would start the server again,
    // or while nothing can be saved: carrying on is better than that.
    restart() {
        if (!this.isRunning || !canRestart()) return;
        if (!this._userServerUp()) {
            console.error('Lifecycle - not restarting: the userserver is not connected, so nothing could be saved.');
            return;
        }
        console.error('Lifecycle - restarting after the error above.');
        this.restarting = true;
        this.closeServer();
    }

    _exit(code) {
        process.exit(this.restarting ? RESTART_EXIT_CODE : code);
    }

    // Sends everything to the userserver (console "save", UW_WORLD_SAVE).
    saveServer() {
        console.info('Lifecycle - saveServer!');
        if (this.world && this._userServerUp()) {
            this._saveStarted = true;
            // (once shutting down it is each player's last save, not an update)
            this.world.save(this.isRunning);
            // The last save of a shutdown: see _stopPlay().
            if (!this.isRunning) this.world.closingSaved = true;
            return true;
        }
        console.warn('Lifecycle - saveServer: user server not connected, nothing saved.');
        return false;
    }

    // SECURITY: from here on the world takes no more packets or logins
    // (packets/packethandler.js, user/playerconnection.js), and nothing is
    // saved after the shutdown's own save. Anyone still playing could otherwise
    // drop an item, let a friend pick it up and log out, and have it in both
    // saves.
    _stopPlay() {
        if (this.world) this.world.closing = true;
    }

    // The userserver is shutting down: it asks for a last save, then sends
    // UW_WORLD_CLOSE (safeExit).
    prepareToClose() {
        if (!this.isRunning) return;
        console.info('Lifecycle - the userserver is shutting down.');
        this.state = State.SAVING;
        this._stopPlay();
        setTimeout(() => {
            console.error('Lifecycle - the userserver never said to close -- forcing exit.');
            process.exit(1);
        }, REMOTE_CLOSE_TIMEOUT_MS).unref();
        for (const hook of this._shutdownHooks) hook();
    }

    // Local shutdown (signal or the console's quit command): save, wait for
    // the userserver to confirm it, then exit.
    closeServer() {
        // A second signal, or UW_WORLD_CLOSE arriving while a local shutdown
        // is already saving, must not start another one.
        if (!this.isRunning) {
            console.info('Lifecycle - closeServer: already shutting down, please wait...');
            return;
        }
        console.info('Lifecycle - closeServer!');
        this.state = State.SAVING;
        this._stopPlay();
        setTimeout(() => {
            console.error('Lifecycle - closeServer: the save was not confirmed in 60s -- forcing exit.');
            this._exit(1);
        }, SAVE_TIMEOUT_MS).unref();
        for (const hook of this._shutdownHooks) hook();

        if (!this._userServerUp()) {
            console.warn('Lifecycle - closeServer: user server not connected, nothing saved.');
            process.exit(1);
            return;
        }
        console.info('Lifecycle - closeServer: asking the userserver for a confirmed save...');
        this._saveStarted = false;
        this.userServer.requestConfirmedSave();
        setTimeout(() => {
            if (this._saveStarted || this.state !== State.SAVING) return;
            console.warn(
                'Lifecycle - closeServer: the userserver did not start the save (older ' +
                    'userserver?) -- saving without confirmation.'
            );
            if (!this.saveServer()) this._exit(1);
            Scheduler.schedule(() => this.safeExit(), UNCONFIRMED_SAVE_WAIT_MS);
        }, SAVE_REQUEST_FALLBACK_MS);
    }

    // UW_WORLD_SAVED: the userserver's answer to closeServer()'s request.
    handleWorldSaved(ok) {
        if (this.state !== State.SAVING) return;
        if (ok) {
            console.info('Lifecycle - the userserver confirmed the save.');
        } else {
            console.error(
                'Lifecycle - the userserver could not confirm the save (timed out ' +
                    'waiting for its database) -- see the userserver log.'
            );
        }
        this.safeExit(ok ? 0 : 1);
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
        Scheduler.schedule(() => this._exit(code || 0), EXIT_FLUSH_MS);
    }
}
