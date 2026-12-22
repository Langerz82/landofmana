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
import { clearReservation } from './reservations.js';
import { rewardInviteIfDue } from '../services/invites.js';
import { funnelEnterWorld, funnelSave } from '../services/funnel.js';

const LOGOUT_SAVE_WAIT_MS = 30 * 1000;
// A character save the database refused is tried again this often, all within
// LOGOUT_SAVE_WAIT_MS: the account counts as in game until then.
const SAVE_RETRY_MS = 5 * 1000;
const SAVE_RETRIES = 4;
// character -> its newest save being written, whichever link it came over.
const latestSaves = new Map();

export default class PlayerSaving {
    handleSavePlayersList(msg) {
        console.info('handleSavePlayersList: ' + JSON.stringify(msg));
    }

    // TODO FIX - Add playername in packet.

    handleSavePlayerData(msg) {
        if (MainConfig && MainConfig.debug)
            console.info('handleSavePlayerData: ' + JSON.stringify(msg));
        else console.info('handleSavePlayerData: ' + msg[0]);

        // Counted until it is written: a shutdown waits for all of them
        // (worldsaving.js isWorldSaved()). FIX: it used to wait for
        // playerSaveData to be empty, which also listed characters that were
        // loaded but never entered the world -- one of those was enough to
        // hold every shutdown until it timed out.
        this.playerSavesInFlight++;
        let finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            this.playerSavesInFlight--;
        };

        // NOTE: this whole handler runs synchronously inside this connection's
        // socket.io 'message' dispatch. Previously nothing here was guarded, so
        // any exception (e.g. malformed msg/data shape) would go uncaught,
        // propagate up through socket.io's internal dispatch for this specific
        // gameserver connection, and could tear the connection down instead of
        // just failing this one save. Wrapping in try/catch turns that into a
        // logged error instead of a dropped connection, and the logged stack
        // pinpoints exactly what's malformed if this is in fact firing.
        try {
            const playerName = msg[0];

            const data = msg[1];

            const update = parseInt(msg[2]) === 1;

            // The account is in game on another world: this one is left over from
            // before its link dropped (handlePlayerLoggedIn has it disconnected),
            // and its data is the older of the two.
            const elsewhere = this.otherWorldWith(data[0][0]);
            if (elsewhere) {
                console.error(
                    'handleSavePlayerData: ' + playerName + ' refused -- ' + data[0][0] +
                        ' is in game on world ' + elsewhere.worldId + '.'
                );
                delete this.playerSaveData[playerName];
                finish();
                return;
            }

            this.playerSaveData[playerName] = 0;

            // Take the username and session hash off the front of the data.
            const username = data[0].shift();
            data[0].shift();

            const info = data[1] || {};
            const baseExp = Number(info.exps && info.exps.base) || 0;
            rewardInviteIfDue(username, Types.getLevel(baseExp));
            // Drop-off counters (funnel.js): first kill, level 2.
            funnelSave(username, Types.getLevel(baseExp), data[3]);

            const save = {};
            latestSaves.set(playerName, save);
            const written = (err) => {
                if (latestSaves.get(playerName) === save) latestSaves.delete(playerName);
                if (err) this.saveFailed = true;
                finish();
                if (!err) DBLogic.createPlayerNameInUser(username, playerName);
                if (!update) {
                    delete this.playerSaveData[playerName];
                    // (not a new login that is waiting at the character list)
                    const user = users.get(username);
                    if (!user || !user.connection || user.connection.isClosed) users.delete(username);
                    if (this.pendingLogouts.has(username)) {
                        this.clearPendingLogout(username);
                        this.loggedInUsers.delete(username);
                    }
                }
            };
            // FIX: a save the database refused was given up on. At logout that
            // lost everything since the last one, and freed the account to load
            // the old data. Not once a newer save has come: it has it all.
            const write = (retries) => {
                DBLogic.savePlayer(username, playerName, data, (err) => {
                    if (!err || retries === 0 || latestSaves.get(playerName) !== save) {
                        written(err);
                        return;
                    }
                    console.error('handleSavePlayerData: ' + playerName + ' not saved, trying again.');
                    setTimeout(() => {
                        if (latestSaves.get(playerName) === save) write(retries - 1);
                        else written(null);
                    }, SAVE_RETRY_MS);
                });
            };
            write(SAVE_RETRIES);
        } catch (err) {
            finish();
            console.error('handleSavePlayerData failed: ' + err.stack);
        }
    }

    handlePlayerLoggedIn(msg) {
        console.info('handlePlayerLoggedIn: ' + JSON.stringify(msg));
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
        } else if (Object.hasOwn(this.playerSaveData, playerName)) {
            // FIX: the gameserver sends the logout save and then this logout
            // notice. Freeing the account here, while that save's writes were
            // still going to Redis (the bank write waits for a read first),
            // let a very quick re-login load the old data -- anything traded
            // or dropped just before logging out came back. Keep the account
            // marked as in game until the save finishes (handleSavePlayerData
            // frees it), with a time limit in case the save never arrives.
            this.clearPendingLogout(username);
            const timer = setTimeout(() => {
                this.pendingLogouts.delete(username);
                console.warn(
                    'handlePlayerLoggedIn: logout save for ' + playerName +
                        ' did not finish in time -- freeing ' + username + ' anyway.'
                );
                this.loggedInUsers.delete(username);
            }, LOGOUT_SAVE_WAIT_MS);
            if (timer.unref) timer.unref();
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

    // NOTE: this only ever arrives for a player the gameserver's own
    // shophandler.js already couldn't find locally (an auction settling for
    // a seller who isn't logged into that world -- see its
    // getPlayerByName()/sendPlayerGold() call site). If the seller *is*
    // found locally, shophandler.js credits player.items.gold in memory
    // directly and this message is never sent at all -- see that call site.
    //
    // REFACTOR: this used to re-check `playerSaveData` here and branch --
    // stage via addPlayerGoldOffline() if the player turned out to still
    // have an active session on this world, otherwise write gold_0 directly
    // via modifyGold(). That branch only existed to avoid a direct gold_0
    // write getting clobbered by a live session's next autosave. Simpler
    // fix: always stage through addPlayerGoldOffline() (redis.js), which
    // just HINCRBYs the amount into this player's "goldoffline" field, no
    // online check needed at all. That field gets read, atomically cleared,
    // and folded into gold_0 the next time this player's data is loaded
    // (DatabaseLogic.loadPlayerInfo(), database/databaselogic.js), which happens
    // before the gameserver ever takes gold_0 as this session's in-memory
    // starting value, so there's no live session left to clobber it. If the
    // player happens to be online on some *other* world right now, the
    // credit simply waits in "goldoffline" until their next login, same as
    // if they were fully offline -- no reverse playerName -> username/world
    // lookup needed either.
    handleAddPlayerGold(msg) {
        const playerName = msg[0];
        const goldAmount = parseInt(msg[1]);

        DBLogic.addPlayerGoldOffline(playerName, goldAmount);
    }
}
