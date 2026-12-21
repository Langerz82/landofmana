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
import { MainConfig, DBLogic, users } from '../core/context.js';
import { rewardInviteIfDue } from '../services/invites.js';
import { funnelEnterWorld, funnelSave } from '../services/funnel.js';

const LOGOUT_SAVE_WAIT_MS = 30 * 1000;

export default class PlayerSaving {
    handleSavePlayersList(msg) {
        console.info('handleSavePlayersList: ' + JSON.stringify(msg));
        if (msg[0].length === 0) {
            this.SAVED_PLAYERS = true;
            return;
        }
        this.SAVED_PLAYERS = false;
    }

    // TODO FIX - Add playername in packet.

    handleSavePlayerData(msg) {
        if (MainConfig && MainConfig.debug)
            console.info('handleSavePlayerData: ' + JSON.stringify(msg));
        else console.info('handleSavePlayerData: ' + msg[0]);

        const self = this;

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

            // FIX: this used to `return` here -- silently discarding the whole
            // save payload (all 7 DB writes below) -- whenever playerName
            // wasn't already a key in playerSaveData. That guard was meant to
            // catch stale saves for a player this WorldHandler never loaded,
            // but it also fires for two legitimate cases where the gameserver
            // is holding perfectly good save data:
            //   1. This WorldHandler instance is per gameserver *connection*
            //      (see `new WorldHandler(...)` in app/connections.js), not per player. If
            //      the gameserver reconnects mid-session, a brand new instance
            //      with an empty playerSaveData is created here, but players
            //      already logged in on the gameserver side don't re-run the
            //      load handshake -- so their next save arrives "unregistered"
            //      even though they're a normal connected player.
            //   2. A save can race ahead of the load handshake finishing (the
            //      handshake sets playerSaveData[playerName] only after all 7
            //      load pieces are collected -- see sendPlayerToWorld/
            //      createPlayerToWorld above).
            // In both cases the incoming data[] is valid and safe to persist,
            // so instead of dropping it we self-register the player here and
            // fall through to the normal save path. Downgraded to console.info
            // since this is now a handled/recovered case, not a lost save.
            if (!Object.hasOwn(this.playerSaveData, playerName)) {
                console.info(
                    'handleSavePlayerData: ' +
                        playerName +
                        ' was not registered in playerSaveData (likely a gameserver reconnect or a save that raced the load handshake) -- self-registering and continuing with save instead of dropping it.'
                );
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

            // FIX: count this save's 7 writes in its own variable. The count
            // used to live in this.playerSaveData[playerName], which is reset
            // to 0 above by every save. When two saves of one player overlap
            // (the 10-minute autosave still writing when the logout save
            // arrives), the reset mixed both saves' callbacks: the count hit 7
            // on the wrong save (often the autosave, which skips the cleanup)
            // and then ran past 7 and never matched again. The logout cleanup
            // never ran, so the account stayed in `users` ("already logged in"
            // until a restart) and SAVED_PLAYERS never went true, making
            // shutdown wait for its 60 s timeout.
            let writesLeft = 7;
            const checkPlayerSaved = function (playerName) {
                try {
                    if (--writesLeft === 0) {
                        DBLogic.createPlayerNameInUser(username, playerName);
                        // REFACTOR: this used to also fire DBLogic.transferOfflineGold()
                        // here, per player, as soon as their own save had completed --
                        // folding anything staged in "goldoffline" into gold_0 at
                        // logout/autosave time. That's gone now: offline gold credits
                        // (addPlayerGoldOffline(), redis.js) are instead folded into
                        // gold_0 at *load* time, in DatabaseLogic.loadPlayerInfo()
                        // (database/databaselogic.js), before the gameserver ever takes gold_0
                        // as this session's in-memory starting value -- see that
                        // function's FIX comment for why folding at load time (rather
                        // than at save time) is what actually closes the "live
                        // session's next autosave clobbers the credit" race, instead
                        // of just working around it with a separate staged field
                        // that still needed a second call site to reconcile.
                        // transferOfflineGold()/addGoldOffline() are removed
                        // entirely; there's nothing left here to call.
                        if (!update) {
                            delete self.playerSaveData[playerName];
                            users.delete(username);
                            if (self.pendingLogouts.has(username)) {
                                self.clearPendingLogout(username);
                                self.loggedInUsers.delete(username);
                            }
                        }
                    }
                    if (Object.keys(self.playerSaveData).length === 0) {
                        self.SAVED_PLAYERS = true;
                    }
                } catch (err) {
                    console.error(
                        'handleSavePlayerData - checkPlayerSaved failed for ' +
                            playerName +
                            ': ' +
                            err.stack
                    );
                }
            };

            DBLogic.savePlayerUserInfo(
                username,
                playerName,
                data[0],
                function (username, playerName, data) {
                    checkPlayerSaved(playerName);
                }
            );

            // NOTE: `username` used to be required here too (in addition to
            // playerName) -- DatabaseLogic.savePlayerInfo() needed it to route
            // gold_1 (data[1][5]) to the shared account-level field. That
            // field's gone from this record now (see redis.js's
            // savePlayerInfo() REFACTOR comment) -- the account's shared gold
            // travels via DBLogic.savePlayerUserInfo() above instead (data[0]'s
            // own 3rd element) -- so this is back to just playerName, like
            // every other per-character save below.
            DBLogic.savePlayerInfo(playerName, data[1], function (playerName) {
                checkPlayerSaved(playerName);
            });

            DBLogic.saveQuests(
                playerName,
                data[2], // array of quest objects
                function (playerName) {
                    checkPlayerSaved(playerName);
                }
            );

            DBLogic.saveAchievements(playerName, data[3], function (playerName) {
                checkPlayerSaved(playerName);
            });

            DBLogic.saveItems(
                playerName,
                0,
                'inventory',
                data[4],
                function (playerName) {
                    checkPlayerSaved(playerName);
                }
            );

            // REFACTOR: bank is account-level now (u:<username> "bank" field,
            // shared across every character on the account) instead of
            // per-character -- see redis.js's loadUserBank()/saveUserBank()/
            // migrateBankToUser() for the full rationale. `playerName` is
            // still passed through (in addition to `username`) since
            // saveUserBank() needs it as the fallback key for an account
            // migrateBankToUser() left on its old per-character bank storage
            // (too many combined bank items to fit one shared bank). Note
            // checkPlayerSaved() below needs the closure's `playerName`
            // regardless, not whatever this callback gets handed back.
            DBLogic.saveUserBank(username, playerName, data[5], function () {
                checkPlayerSaved(playerName);
            });

            DBLogic.saveItems(
                playerName,
                2,
                'equipment',
                data[6],
                function (playerName) {
                    checkPlayerSaved(playerName);
                }
            );
        } catch (err) {
            console.error('handleSavePlayerData failed: ' + err.stack);
        }
    }

    handlePlayerLoggedIn(msg) {
        console.info('handlePlayerLoggedIn: ' + JSON.stringify(msg));
        const status = Number(msg[0]);
        const username = msg[1];
        const playerName = msg[2];

        if (status === 1) {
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
