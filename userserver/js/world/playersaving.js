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

// Saving characters, for a WorldHandler (worldhandler.js): the character data
// a gameserver sends back, and players entering and leaving the world. Mixed
// into WorldHandler.prototype by worldhandler.js.

import { Types } from '../core/common.js';
import { MainConfig, DBLogic, users, worldHandlers } from '../core/context.js';
import { inBackground } from '../core/background.js';
import { clearReservation, whileSaving } from './reservations.js';
import { enteredWithOlderCopy } from './loadcredits.js';
import { rewardInviteIfDue } from '../services/invites.js';
import { funnelEnterWorld, funnelSave } from '../services/funnel.js';

const LOGOUT_SAVE_WAIT_MS = 30 * 1000;
// A character save the database refused is tried again this often. The account
// can't be loaded until that is over (reservations.js whileSaving()).
const SAVE_RETRY_MS = 5 * 1000;
const SAVE_RETRIES = 4;
// character -> its newest save being written, whichever link it came over.
const latestSaves = new Map();

export default class PlayerSaving {
    handleSavePlayersList(msg) {
        console.debug('handleSavePlayersList: ' + JSON.stringify(msg));
    }

    // [playerName, data, update]: update 0 is the save made at logout. The front
    // of data's first part is the username and session hash.
    handleSavePlayerData(msg) {
        if (MainConfig.debug)
            console.info('handleSavePlayerData: ' + JSON.stringify(msg));
        else console.info('handleSavePlayerData: ' + msg[0]);

        const [playerName, data] = msg;
        const [username, , ...account] = data[0];
        const isLogout = parseInt(msg[2]) !== 1;

        // The account is in game on another world: this one is left over from
        // before its link dropped (handlePlayerLoggedIn has it disconnected),
        // and its data is the older of the two.
        const elsewhere = this.otherWorldWith(username);
        if (elsewhere) {
            console.error(
                'handleSavePlayerData: ' + playerName + ' refused -- ' + username +
                    ' is in game on world ' + elsewhere.worldId + '.'
            );
            this.savingPlayers.delete(playerName);
            return;
        }

        const info = data[1] || {};
        const level = Types.getLevel(Number(info.exps && info.exps.base) || 0);
        rewardInviteIfDue(username, level);
        // Drop-off counters (funnel.js): first kill, level 2.
        funnelSave(username, level, data[3]);

        this.savingPlayers.add(playerName);
        // Pending until it is written: a shutdown waits for all of them.
        const written = this.trackWrite(
            'character ' + playerName,
            whileSaving(username, () => this.writePlayer(username, playerName, [account, ...data.slice(1)]))
        );
        inBackground(
            written.then((ok) => {
                if (ok) this.trackWrite('character list of ' + username, DBLogic.createPlayerNameInUser(username, playerName));
                if (isLogout) this.finishLogout(username, playerName);
            }),
            'handleSavePlayerData ' + playerName
        );
    }

    // Writes a character save. One the database refuses is tried again -- at
    // logout, giving up would lose everything since the last one, and free the
    // account to load the old data -- but not once a newer save has come: it has
    // it all.
    async writePlayer(username, playerName, data) {
        const save = {};
        latestSaves.set(playerName, save);
        const isLatest = () => latestSaves.get(playerName) === save;
        try {
            for (let retries = SAVE_RETRIES; ; retries--) {
                try {
                    await DBLogic.savePlayer(username, playerName, data);
                    return;
                } catch (err) {
                    if (!isLatest()) return;
                    if (retries === 0) throw err;
                    console.error('handleSavePlayerData: ' + playerName + ' not saved, trying again: ' + err);
                }
                await new Promise((resolve) => setTimeout(resolve, SAVE_RETRY_MS));
                if (!isLatest()) return;
            }
        } finally {
            if (isLatest()) latestSaves.delete(playerName);
        }
    }

    // The save made at logout is done with: the account is free.
    finishLogout(username, playerName) {
        this.savingPlayers.delete(playerName);
        // (not a new login that is waiting at the character list)
        const user = users.get(username);
        if (!user || !user.connection || user.connection.isClosed) users.delete(username);
        if (this.pendingLogouts.has(username)) {
            this.clearPendingLogout(username);
            this.loggedInUsers.delete(username);
        }
    }

    handlePlayerLoggedIn(msg) {
        console.debug('handlePlayerLoggedIn: ' + JSON.stringify(msg));
        const status = Number(msg[0]);
        const username = msg[1];
        const playerName = msg[2];
        this.lostPlayers.delete(username); // back, or gone

        if (status === 1) {
            if (this.otherWorldWith(username)) {
                console.warn('handlePlayerLoggedIn: ' + username + ' is in game on another world.');
                this.send([Types.UserMessages.UW_KICK_USER, username]);
                return;
            }
            clearReservation(username);
            enteredWithOlderCopy(username, playerName);
            // Another load for the account that hasn't been answered: it read
            // the data this session is about to change.
            for (const wh of worldHandlers) {
                for (const [name, user] of wh.pendingLogins) {
                    if (user.name === username) wh.failPendingLogin(user, name, 'already in game');
                }
            }
            this.clearPendingLogout(username);
            this.loggedInUsers.set(username, users.get(username));
            funnelEnterWorld(username); // drop-off counters (funnel.js)
        } else if (this.savingPlayers.has(playerName)) {
            // The gameserver sends the logout save and then this logout
            // notice. Freeing the account here, while that save is still being
            // written, would let a very quick re-login load the old data --
            // anything traded or dropped just before logging out would come back.
            // Keep the account marked as in game until the save finishes
            // (finishLogout() frees it), with a time limit in case it never does.
            this.clearPendingLogout(username);
            const timer = setTimeout(() => {
                this.pendingLogouts.delete(username);
                console.warn(
                    'handlePlayerLoggedIn: logout save for ' + playerName +
                        ' did not finish in time -- freeing ' + username + ' anyway.'
                );
                this.loggedInUsers.delete(username);
            }, LOGOUT_SAVE_WAIT_MS);
            timer.unref?.();
            this.pendingLogouts.set(username, timer);
        } else {
            this.loggedInUsers.delete(username);
        }
    }

    // [username, playerName]: the connection was lost, the player is still in game.
    handlePlayerLost(msg) {
        if (this.loggedInUsers.has(msg[0])) this.lostPlayers.set(msg[0], msg[1]);
    }

    // Another connected world the account is in game on, if any.
    otherWorldWith(username) {
        return worldHandlers.find((wh) => wh !== this && wh.loggedInUsers.has(username));
    }

    clearPendingLogout(username) {
        const timer = this.pendingLogouts.get(username);
        if (timer) clearTimeout(timer);
        this.pendingLogouts.delete(username);
    }

    // [playerName, gold]: a sale to a seller who isn't on that world (one who is
    // gets the gold there, in the gameserver's memory). Always staged in
    // "goldoffline", which is added to the character's gold the next time it is
    // loaded (DatabaseLogic.loadPlayerInfo()) -- never written to the gold itself:
    // the next save of a session in game, on another world say, would undo it.
    handleAddPlayerGold(msg) {
        inBackground(DBLogic.addPlayerGoldOffline(msg[0], parseInt(msg[1])), 'addPlayerGoldOffline ' + msg[0]);
    }
}
