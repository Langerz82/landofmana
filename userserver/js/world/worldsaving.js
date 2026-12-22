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
    // closing: this userserver is shutting down, so this is the last save.
    sendWorldSave(closing = false) {
        console.info('worldHandler - UW_WORLD_SAVE.');
        // FIX: the SAVED_* flags used to keep whatever the last autosave left
        // them at -- usually all true -- so on shutdown savedWorldState()
        // could say "saved" before this save had even reached us, and the
        // gameserver was told to close while its data was still on the way.
        // Now each SAVE handler marks its flag false when its database write
        // starts and true when it finishes, and nothing counts as saved
        // until the gameserver's WU_WORLD_SAVE_DONE (sent after all its save
        // messages) has arrived.
        this.saveDoneReceived = false;
        this.saveFailed = false;
        this.SAVED_AUCTIONS = true;
        this.SAVED_LOOKS = true;
        this.SAVED_BANS = true;
        this.SAVED_GUILDS = true;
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
            // FIX: "saved" used to be answered whether or not the database had
            // taken the writes.
            const finished = this.isWorldSaved();
            const saved = finished && !this.saveFailed;
            if (!finished && Date.now() < deadline) return;
            clearInterval(this.saveConfirmTimer);
            this.saveConfirmTimer = null;
            if (!saved) {
                this.savedWorldState(); // logs which part is still missing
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

    isWorldSaved() {
        return (
            this.saveDoneReceived &&
            this.SAVED_GUILDS &&
            this.playerSavesInFlight === 0 &&
            this.SAVED_LOOKS &&
            this.SAVED_AUCTIONS &&
            this.SAVED_BANS
        );
    }

    savedWorldState() {
        console.info('WorldHandler, savedWorldState');
        console.info('player saves still being written: ' + this.playerSavesInFlight);
        console.info('SAVED_LOOKS: ' + this.SAVED_LOOKS);
        console.info('SAVED_AUCTIONS: ' + this.SAVED_AUCTIONS);
        console.info('SAVED_BANS: ' + this.SAVED_BANS);
        console.info('SAVED_GUILDS: ' + this.SAVED_GUILDS);
        console.info('saveDoneReceived: ' + this.saveDoneReceived);
        return this.isWorldSaved();
    }
}
