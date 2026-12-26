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

// Whole-world saves for a WorldHandler (worldhandler.js): asking the
// gameserver to save or close, and knowing when every write has finished.
// Mixed into WorldHandler.prototype by worldhandler.js.

import { Types } from '../core/common.js';

// How long handleWorldSaveRequest waits for the database writes before
// answering UW_WORLD_SAVED [0]. Below the gameserver's own 60s forced exit,
// so the gameserver hears the outcome.
const SAVE_CONFIRM_TIMEOUT_MS = 50 * 1000;
const SAVE_CONFIRM_POLL_MS = 250;

export default class WorldSaving {
    // Counts a database write as pending until it has finished; one that fails is
    // logged and makes the world's save a failed one. `what` names it in the log.
    // Resolves to whether it was written, never rejects.
    async trackWrite(what, writing) {
        const write = { what };
        this.pendingWrites.add(write);
        try {
            await writing;
            return true;
        } catch (err) {
            this.saveFailed = true;
            console.error('worldHandler: ' + what + ' not saved: ' + ((err && err.stack) || err));
            return false;
        } finally {
            this.pendingWrites.delete(write);
        }
    }

    // closing: this userserver is shutting down, so this is the last save.
    sendWorldSave(closing = false) {
        console.info('worldHandler - UW_WORLD_SAVE.');
        // Nothing counts as saved until the gameserver's WU_WORLD_SAVE_DONE (sent
        // after all its save messages) has arrived. Writes still running from
        // before this save stay in pendingWrites, and are waited for as well.
        this.saveDoneReceived = false;
        this.saveFailed = false;
        this.send(closing ? [Types.UserMessages.UW_WORLD_SAVE, 1] : [Types.UserMessages.UW_WORLD_SAVE]);
    }

    sendWorldClose() {
        console.info('worldHandler - UW_WORLD_CLOSE.');
        this.send([Types.UserMessages.UW_WORLD_CLOSE]);
    }

    // The gameserver is shutting down on its own and wants to exit only once
    // its data is in the database: run the normal save, then answer
    // UW_WORLD_SAVED [1] when every write has finished, or [0] on timeout.
    handleWorldSaveRequest() {
        if (this.saveConfirmTimer) return;
        console.info('worldHandler - WU_WORLD_SAVE_REQUEST.');
        this.sendWorldSave();
        const deadline = Date.now() + SAVE_CONFIRM_TIMEOUT_MS;
        this.saveConfirmTimer = setInterval(() => {
            const finished = this.isWorldSaved();
            const saved = finished && !this.saveFailed;
            if (!finished && Date.now() < deadline) return;
            clearInterval(this.saveConfirmTimer);
            this.saveConfirmTimer = null;
            if (!saved) {
                this.logSaveState(); // which part is still missing
                console.error(
                    'worldHandler: save requested by the gameserver ' +
                        (finished
                            ? 'failed: the database refused part of it (see above).'
                            : 'did not finish in ' + SAVE_CONFIRM_TIMEOUT_MS / 1000 + 's.')
                );
            }
            try {
                this.send([Types.UserMessages.UW_WORLD_SAVED, saved ? 1 : 0]);
            } catch (e) {
                console.error('UW_WORLD_SAVED send failed: ' + ((e && e.stack) || e));
            }
        }, SAVE_CONFIRM_POLL_MS);
    }

    // The gameserver has sent every save message for the last UW_WORLD_SAVE.
    handleWorldSaveDone() {
        console.info('worldHandler - WU_WORLD_SAVE_DONE.');
        this.saveDoneReceived = true;
    }

    // Everything the last UW_WORLD_SAVE asked for has reached the database (or
    // failed to: saveFailed).
    isWorldSaved() {
        return this.saveDoneReceived && this.pendingWrites.size === 0;
    }

    logSaveState() {
        console.info(
            'world save: the gameserver has ' + (this.saveDoneReceived ? '' : 'NOT ') + 'sent everything; ' +
                this.pendingWrites.size + ' write(s) pending' +
                [...this.pendingWrites].map((w, i) => (i === 0 ? ': ' : ', ') + w.what).join('')
        );
    }

    // For the shutdown, which polls it (app/lifecycle.js).
    savedWorldState() {
        this.logSaveState();
        return this.isWorldSaved();
    }
}
