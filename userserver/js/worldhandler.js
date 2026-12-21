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


import crypto from 'crypto';
import { checkWithReason, logRejectedPacket } from './rejectlog.js';
import UserMessages from './usermessage.js';
import Leaderboard from './leaderboard.js';
import { rewardInviteIfDue } from './invites.js';
import { funnelEnterWorld, funnelSave } from './funnel.js';
// FIX: this file used `Types.UserMessages.*` (in the `listener` below) and
// `Utils.ArrayParseInt` (in sendLooksToWorld) with no import for either --
// same missing-import pattern just fixed in format.js, and for the same
// reason it didn't already blow up: every reference here lives inside a
// runtime callback (the connection listener, or a DBLogic.* callback), not
// at module-load time, so by the time any of them actually run, main.js has
// long since imported common.js and set global.Types/global.Utils. Safe in
// practice, but still a hidden load-order dependency for no reason -- Types
// and Utils are both static, already-resolved exports from common.js with
// no import cycle back to this file.
import { Types, Utils } from './common.js';
import worldUserProtocol from './protocol.js';
// Runtime state filled in by main.js at startup (see context.js).
import { MainConfig, DBLogic, worldHandlers, users } from './context.js';

// Every new character starts with STARTER_FLASK_COUNT small health flasks
// ("Flask +500 HP", shared/data/items2.json id 34) on shortcut 1.
const STARTER_FLASK_KIND = 34;
const STARTER_FLASK_COUNT = 10;
// ...and Deadly Attack (shared/data/skills2.json index 2) on shortcut 2, so
// the guide's skills lesson (Guide Aria, map1) can point straight at it.
const STARTER_SKILL = 2;
const LOGOUT_SAVE_WAIT_MS = 30 * 1000;
// How long handleWorldSaveRequest waits for the database writes before
// answering UW_WORLD_SAVED [0]. Below the gameserver's own 60s forced exit,
// so the gameserver hears the outcome.
const SAVE_CONFIRM_TIMEOUT_MS = 50 * 1000;
const SAVE_CONFIRM_POLL_MS = 250;

// FIX: added for handleGameServerInfo()'s shared-secret comparison below --
// plain `===` on a password/secret string short-circuits on the first
// mismatched character, a timing side channel against the boundary that
// decides which connections are trusted as a real gameserver (and so get
// handed auction/looks/ban data). Not added to the shared Utils
// (shared/js/utils.js) since that file is also bundled into the browser
// client, where Node's `crypto` module isn't available.
function safeCompare(a, b) {
    const bufA = Buffer.from(String(a), 'utf8');
    const bufB = Buffer.from(String(b), 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

// Highest world id handed out (format.js accepts 0..10 for the world
// number in CU_LOGIN_PLAYER / CU_CREATE_PLAYER).
const MAX_WORLD_ID = 10;

class WorldHandler {
    constructor(main, connection) {
        const self = this;

        this.main = main;
        this.connection = connection;
        this.world = null;

        this.SAVED_AUCTIONS = false;
        this.SAVED_LOOKS = false;
        this.SAVED_BANS = false;
        this.SAVED_PLAYERS = true;
        this.SAVED_GUILDS = true;
        // Set when the gameserver sends WU_WORLD_SAVE_DONE after the saves
        // answering our last UW_WORLD_SAVE; cleared by sendWorldSave().
        this.saveDoneReceived = false;
        this.playerSaveData = {};
        this.playerLoadData = {};
        this.playerCreateData = {};
        this.loggedInUsers = new Map();

        // FIX: this WorldHandler instance is a singleton shared by every
        // player logging into this world (one instance per connected
        // gameserver -- see main.js's `worldHandlers` array), not one per
        // player. sendPlayerToWorld()/createPlayerToWorld() used to stash
        // the player's `user` object on the shared `this.user` field while
        // several async DB calls (DBH.loadPlayerUserInfo, etc.) were still
        // in flight. If a second player logged in before the first
        // player's DB calls resolved, `this.user` got overwritten with the
        // second player's `user` -- so the first player's load-data
        // package (and the eventual WorldReady reply routed via
        // sendClient()) got stamped with the WRONG user's hash/connection.
        // The gameserver then failed to find that (mismatched) hash in its
        // `hashes` map and disconnected the client -- exactly the
        // "second player logs in, another connection closes" symptom.
        // `playerLoadData`/`playerCreateData` above already avoid this by
        // being keyed per-playername; `pendingLogins` does the same for
        // the `user` object itself, so concurrent logins can no longer
        // clobber each other.
        this.pendingLogins = new Map();
        // username -> fallback timer, while a logged-out player's last save
        // is still being written (see handlePlayerLoggedIn).
        this.pendingLogouts = new Map();

        this.block = false;
        this.listener = function (message) {
            if (MainConfig && MainConfig.debug)
                console.info('recv[0]=' + message);
            const action = parseInt(message[0]);
            if (!action) return;

            // FIX: was `self.connection.close(...)` -- this listener handles
            // every WU_* message a connected gameserver sends on its link to
            // this userserver (see main.js's `new WorldHandler(main, conn)`,
            // one instance per connected gameserver). Closing the connection
            // over one malformed packet doesn't just drop that packet -- it
            // tears down this world's entire gameserver<->userserver link,
            // taking every in-flight login, save, and auction/looks/ban sync
            // for every player currently connected to that gameserver down
            // with it, over what formatChecker.check() has already logged
            // the specific reason for (describeZodError() output, just above
            // this call -- see format.js). That's a disproportionate
            // response to a single bad packet, and this is the
            // operator-controlled gameserver link, not an untrusted client
            // socket (contrast this with a real untrusted-input boundary,
            // where closing on a format failure is the right call). Log and
            // drop just this one packet instead, and keep the connection --
            // and every other player currently relying on it -- alive.
            const formatResult = checkWithReason(message);
            if (!formatResult.ok) {
                // Full detail (the format error and the packet itself, as a
                // ready `replay <packet>` command) goes to reject.log, not
                // here -- see rejectlog.js. Logged via JSON.stringify (not
                // the old "discarding: " + message string concatenation,
                // which coerces the array to a string via '+' and mangles
                // any object-valued field to "[object Object]" -- e.g.
                // WU_SAVE_PLAYER_DATA's user-info record) so the packet
                // round-trips losslessly.
                logRejectedPacket(
                    'source=worldhandler action=' + action + ' reason: ' + formatResult.reason,
                    JSON.stringify(message)
                );
                console.info(
                    'worldHandler: rejected malformed ' +
                        action +
                        ' packet from gameserver, discarding -- see reject.log'
                );
                return;
            }
            message.shift();

            if (action === Types.UserMessages.WU_GAMESERVER_INFO) {
                self.handleGameServerInfo(message);
                return;
            }

            if (!self.game_server) return;

            if (action === Types.UserMessages.WU_UPDATE_PLAYER_COUNT) {
                self.handleUpdatePlayerCount(message);
                return;
            } else if (action === Types.UserMessages.WU_SAVE_PLAYER_DATA) {
                self.handleSavePlayerData(message);
                return;
            } else if (action === Types.UserMessages.WU_PLAYER_LOGGED_IN) {
                self.handlePlayerLoggedIn(message);
                return;
            } else if (action === Types.UserMessages.WU_SAVE_PLAYERS_LIST) {
                self.handleSavePlayersList(message);
                return;
            } else if (action === Types.UserMessages.WU_PLAYER_LOADED) {
                self.handlePlayerLoaded(message);
                return;
            } else if (action === Types.UserMessages.WU_SAVE_PLAYER_AUCTIONS) {
                self.handleSavePlayerAuctions(message);
                return;
            } else if (action === Types.UserMessages.WU_SAVE_PLAYER_LOOKS) {
                self.handleSavePlayerLooks(message);
                return;
            } else if (action === Types.UserMessages.WU_SAVE_USER_BANS) {
                self.handleSaveUserBans(message);
                return;
            } else if (action === Types.UserMessages.WU_ADD_PLAYER_GOLD) {
                self.handleAddPlayerGold(message);
                return;
            } else if (action === Types.UserMessages.WU_SAVE_GUILDS) {
                self.handleSaveGuilds(message);
                return;
            } else if (action === Types.UserMessages.WU_WORLD_SAVE_REQUEST) {
                self.handleWorldSaveRequest();
                return;
            } else if (action === Types.UserMessages.WU_WORLD_SAVE_DONE) {
                console.info('worldHandler - WU_WORLD_SAVE_DONE.');
                self.saveDoneReceived = true;
                return;
            }
        };
        this.connection.listen(this.listener);
    }

    // Everything sent to the gameserver goes through here and is checked
    // against the shared protocol first (shared/server/protocol/worlduser.js):
    // a mismatch is logged, naming the field, and the message is still sent
    // (the gameserver rejects it too).
    send(message) {
        worldUserProtocol.checkOutgoing(message, 'WorldHandler');
        this.connection.send(message);
    }

    // FIX: used to read the shared `this.user` singleton instead of taking
    // the target user explicitly -- see the `pendingLogins` comment in the
    // constructor. That meant a reply could get routed to whichever
    // player's login happened to be the most recent, not necessarily the
    // player the message was actually about.
    sendClient(user, message) {
        if (user) user.connection.send(message.serialize());
        else {
            console.warn(
                'sendClient called without user set: ' +
                    JSON.stringify(message.serialize())
            );
        }
    }

    sendMessage(message) {
        this.send(message.serialize());
    }

    handleSavePlayersList(msg) {
        console.info('handleSavePlayersList: ' + JSON.stringify(msg));
        if (msg[0].length === 0) {
            this.SAVED_PLAYERS = true;
            return;
        }
        this.SAVED_PLAYERS = false;
    }

    handleSavePlayerAuctions(msg) {
        console.info(
            'worldHandler, handleSavePlayerAuctions: ' + JSON.stringify(msg)
        );
        const self = this;
        if (!this.world) {
            console.warn('handleSavePlayerAuctions: world is not set.');
            return;
        }
        // FIX: an empty list used to be skipped, so once the last listing was
        // bought or removed the old list stayed in Redis and came back on the
        // next start -- the items were duplicated. The gameserver now refuses
        // to save before it has loaded the listings (auction.js save()), so
        // an empty list here really means "no listings".
        this.SAVED_AUCTIONS = false;
        DBLogic.saveAuctions(this.world.key, msg, function (key, data) {
            self.SAVED_AUCTIONS = true;
        });
    }

    // [json] -- every guild on this world (format.js has already checked it
    // is a JSON string within the size limit).
    handleSaveGuilds(msg) {
        if (!this.world) {
            console.warn('handleSaveGuilds: world is not set.');
            return;
        }
        const self = this;
        this.SAVED_GUILDS = false;
        DBLogic.saveGuilds(this.world.key, msg[0], function () {
            self.SAVED_GUILDS = true;
        });
    }

    handleSavePlayerLooks(msg) {
        console.info(
            'worldHandler, handleSavePlayerLooks: ' /*+JSON.stringify(msg)*/
        );
        const self = this;
        if (!this.world) {
            console.warn('handleSavePlayerLooks: world is not set.');
            return;
        }
        // msg[0]: the prices, an array of numbers (format.js checks it).
        this.SAVED_LOOKS = false;
        DBLogic.saveLooks(this.world.key, msg[0], function (key, data) {
            self.SAVED_LOOKS = true;
        });
    }

    handleSaveUserBans(msg) {
        console.info(
            'worldHandler, handleSaveUserBans: ' /*+JSON.stringify(msg)*/
        );
        const self = this;
        if (!this.world) {
            console.warn('handleSaveUserBans: world is not set.');
            return;
        }
        if (Array.isArray(msg[0]) && msg[0].length === 0) {
            self.SAVED_BANS = true;
            return;
        }

        // CHANGE: bans are userserver-wide (see loadBans()/saveBans() in
        // redis.js). Merge these into the shared ban list, then push the
        // updated list to EVERY attached gameserver, so a ban issued on one
        // gameserver takes effect on all of them straight away.
        self.SAVED_BANS = false;
        DBLogic.saveBans(msg[0], function () {
            self.SAVED_BANS = true;
            DBLogic.loadBans(function (data) {
                for (const wh of worldHandlers) {
                    if (wh.world && wh.game_server) {
                        wh.sendMessage(new UserMessages.LoadUserBans(data));
                    }
                }
            });
        });
    }

    // Tells the gameserver why (UW_AUTH_FAILED) and disconnects it. This is a
    // server-initiated socket.io disconnect, so the gameserver's
    // socket.io-client does not auto-reconnect and retry the same password.
    rejectAuth(reason) {
        console.warn(
            'WorldHandler: gameserver authentication failed (' + reason + '), disconnecting.'
        );
        try {
            this.send([Types.UserMessages.UW_AUTH_FAILED, reason]);
        } catch (err) {
            console.warn('rejectAuth: send failed: ' + err.message);
        }
        this.connection.disconnect();
    }

    release() {
        console.info('worldHandler released.');
        for (const timer of this.pendingLogouts.values()) clearTimeout(timer);
        this.pendingLogouts.clear();
        for (const tmp of this.loggedInUsers) {
            console.info('releasing user: ' + tmp);
        }
        // FIX: these used to be `delete`d, but User objects can still hold
        // this handler (user.worldHandler) -- their onClose then called
        // abandonPendingLogin(), and `.has` on the deleted map threw.
        // Clearing keeps every later call safe.
        this.loggedInUsers.clear();
        this.pendingLogins.clear();
        // FIX: `delete this;` is a no-op -- delete only removes properties
        // from an object via a property reference; `this` itself isn't a
        // deletable binding, so this line never did anything. Removed.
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
        } else if (this.playerSaveData.hasOwnProperty(playerName)) {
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

    handleGameServerInfo(msg) {
        // FIX: this used to log the whole message, including the
        // gameserver's password (msg[5]).
        console.info('handleGameServerInfo: world ' + msg[0]);
        const self = this;

        const world = {
            name: msg[0],
            count: parseInt(msg[1]),
            maxCount: parseInt(msg[2]),
            ipAddress: msg[3],
            port: parseInt(msg[4]),
            password: msg[5],
            key: msg[6]
        };

        if (safeCompare(world.password, MainConfig.user_password)) {
            this.game_server = true;
        } else {
            // FIX: a wrong password used to be silently ignored, leaving the
            // connection open (unlimited guesses) and listed as a world.
            this.rejectAuth('badpassword');
            return;
        }

        // FIX: clients pick a world by the number in UC_WORLDS, which used to
        // be the world's position in worldHandlers. When a gameserver dropped,
        // every later world moved up one place, so a player choosing from a
        // list they got earlier was sent to (or had a character created on)
        // a different world. Each world now keeps the same id while it is
        // connected: the lowest id no other connected world is using. A
        // gameserver that reconnects usually gets its old id back.
        if (this.worldId === undefined) {
            const used = new Set(
                worldHandlers.filter((wh) => wh !== this && wh.world).map((wh) => wh.worldId)
            );
            let id = 0;
            while (used.has(id)) id++;
            if (id > MAX_WORLD_ID) {
                this.rejectAuth('toomanyworlds');
                return;
            }
            this.worldId = id;
        }

        this.world = world;
        // Only now, authenticated, does this handler become a selectable
        // world (see handleConnectWorld in main.js).
        if (!worldHandlers.includes(this)) worldHandlers.push(this);
        console.info('World "' + world.name + '" registered as world id ' + this.worldId);

        self.sendAuctionsToWorld(self.worldIndex);
        self.sendLooksToWorld(self.worldIndex);
        self.sendBansToWorld(self.worldIndex);
        self.sendGuildsToWorld();
        Leaderboard.sendToWorld(self);
    }

    handleUpdatePlayerCount(msg) {
        this.world.count = parseInt(msg[0]);
        this.world.maxCount = parseInt(msg[1]);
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
            //      (see `new WorldHandler(...)` in main.js), not per player. If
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
            if (!this.playerSaveData.hasOwnProperty(playerName)) {
                console.info(
                    'handleSavePlayerData: ' +
                        playerName +
                        ' was not registered in playerSaveData (likely a gameserver reconnect or a save that raced the load handshake) -- self-registering and continuing with save instead of dropping it.'
                );
            }

            this.playerSaveData[playerName] = 0;

            // NOTE - Remove the userame and hash from the data.
            const username = data[0].shift();
            const hash = data[0].shift();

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

    handlePlayerLoaded(msg) {
        console.info('handlePlayerLoaded');
        // FIX: the gameserver now includes playerName as the first field
        // (see gameserver/js/user/userhandler.js's handleLoadPlayerData) so
        // this response can be matched back to the right pending login via
        // `pendingLogins` instead of assuming it's whichever user happens
        // to be sitting in the old shared `this.user` field.
        const playerName = msg[0],
            protocol = msg[1],
            address = msg[2],
            port = msg[3];

        const user = this.pendingLogins.get(playerName);
        if (!user) {
            console.warn(
                'handlePlayerLoaded: no pending login for player ' + playerName
            );
            return;
        }
        this.pendingLogins.delete(playerName);

        this.sendClient(
            user,
            new UserMessages.WorldReady(user, protocol, address, port)
        );
        this.block = false;
    }

    // FIX: if the client disconnects from the userserver while a login is
    // still mid-flight -- after sendPlayerToWorld()/createPlayerToWorld()
    // kicked off the async DBH.* calls but before this world's gameserver
    // confirms with WU_PLAYER_LOADED (handlePlayerLoaded above) -- nothing
    // was ever removing that player's entries from pendingLogins,
    // playerLoadData, playerCreateData, or playerSaveData. They'd sit in
    // memory, keyed by playername, until this whole WorldHandler is
    // released (i.e. the gameserver itself reconnects/restarts), holding a
    // reference to the now-dead `user`/connection the whole time.
    // main.js's conn.onClose calls this for every disconnecting client so
    // any login that was abandoned mid-load gets cleared out immediately
    // instead of leaking.
    //
    // FIX: this used to run all three deletes unconditionally, on the claim
    // that each is "a safe no-op if that player already finished loading."
    // That's true for playerLoadData/playerCreateData -- they're deleted
    // the moment the 7-piece load handshake completes (see
    // sendPlayerToWorld/createPlayerToWorld above) -- but it's false for
    // playerSaveData: that entry is set up at the *end* of that same
    // handshake and stays alive for as long as the player is in-game,
    // getting reused on every autosave and on the final logout save (see
    // handleSavePlayerData above). Since main.js's conn.onClose calls this
    // for *every* disconnect -- not just abandoned mid-login ones -- a
    // normal logout was hitting this too. And a normal logout is exactly
    // when the gameserver is asynchronously gathering that player's data to
    // send a final WU_SAVE_PLAYER_DATA. The client's userserver-side
    // connection closing and the gameserver's async save prep are two
    // independent races with no ordering guarantee between them, so this
    // cleanup would routinely win the race and delete
    // playerSaveData[playername] out from under an in-flight (or
    // about-to-arrive) save -- producing "CANNOT SAVE PLAYER AS NOT SENT TO
    // GAME SERVER" on what should have been an ordinary logout save.
    // This function's actual job is cleaning up an *abandoned* login: one
    // that never reached the pendingLogins/WU_PLAYER_LOADED handshake (see
    // handlePlayerLoaded above). If pendingLogins doesn't have this
    // playername, the player already finished logging in, so none of this
    // per-login state is stale -- playerSaveData in particular may be
    // actively in use -- and none of it should be touched here.
    abandonPendingLogin(playername) {
        if (!playername) return;

        if (!this.pendingLogins.has(playername)) return;

        console.info(
            'abandonPendingLogin: clearing pending login for ' + playername
        );
        this.pendingLogins.delete(playername);
        delete this.playerLoadData[playername];
        delete this.playerCreateData[playername];
        delete this.playerSaveData[playername];
    }

    // Marks the start of one load of `playername` for `user`, and returns a
    // check that is true only while that same load is still the pending
    // one. The DB callbacks of a load that was abandoned (database error,
    // disconnect) can still arrive after the player has started a new
    // load: without this they were counted into the new load's data, and a
    // late error abandoned the new load.
    startLoginAttempt(user, playername) {
        const attempt = {};
        user.loginAttempt = attempt;
        return () =>
            this.pendingLogins.get(playername) === user &&
            user.loginAttempt === attempt;
    }

    // A database read for this login failed (the DB layer passes null):
    // drop the half-loaded state and tell the client, which can try again.
    // Before, the load just never finished, or carried on with empty data
    // that the next save wrote over the real character.
    failPendingLogin(user, playername) {
        if (!this.pendingLogins.has(playername)) return; // already handled
        console.error(
            'WorldHandler: loading ' + playername + ' failed (database error) -- login abandoned.'
        );
        this.abandonPendingLogin(playername);
        this.block = false;
        if (user) {
            // The client may try again (see handleLoginPlayer).
            user.enteringWorld = false;
            user.createPlayerPending = false;
        }
        if (user && user.connection) {
            user.connection.send([Types.UserMessages.UC_ERROR, 'servererror']);
        }
    }

    handleCreatePlayerInfo(playername) {
        console.info('handleCreatePlayerInfo');
        // Same object shape DatabaseLogic.loadPlayerInfo() hands back for an
        // existing character (see database/redis/storageformat.js).
        return {
            name: playername,
            map: { mapIndex: 0, x: 0, y: 0, orientation: 0 },
            stats: { attack: 2, defense: 2, health: 2, energy: 2, luck: 2, free: 0 },
            exps: {
                base: 0, attack: 0, defense: 0, move: 0, sword: 0,
                bow: 0, hammer: 0, axe: 0, logging: 0, mining: 0
            },
            gold: 0,
            bankGold: 0,
            skills: [0, 0, 0, 0, 0, 0, 0],
            pStats: { pvpKills: 0, pvpDeaths: 0 },
            sprites: { armor: 77, weapon: 0, archerArmor: 151, archerWeapon: 50 },
            colors: [0, 0],
            // Shortcut 1 (slot 0): the starter flasks (type 1 = item, id =
            // item kind), see handleCreatePlayerInventory(). Shortcut 2
            // (slot 1): Deadly Attack (type 2 = skill, id = skill index).
            shortcuts: {
                0: [0, 1, STARTER_FLASK_KIND],
                1: [1, 2, STARTER_SKILL]
            },
            completeQuests: {},
            // Tells the gameserver this character is brand new, so it can
            // drop a guild place left by a deleted character of the same name
            // (guildmanager.js dropStaleMembership). Not saved.
            created: 1
        };
    }

    handleCreatePlayerQuests(playername) {
        console.info('handleCreatePlayerQuests');
        return [];
    }

    handleCreatePlayerAchievements(playername) {
        console.info('handleCreatePlayerAchievements');
        return [];
    }

    handleCreatePlayerItems(playername) {
        console.info('handleCreatePlayerItems');
        return [];
    }

    // A brand-new character's inventory: STARTER_FLASK_COUNT small health
    // flasks in slot 0. Rows are [slot, kind, count, durability,
    // durabilityMax, exp] (gameserver user/userhandler.js
    // handleLoadPlayerItems()); consumables have no durability.
    handleCreatePlayerInventory(playername) {
        console.info('handleCreatePlayerInventory');
        return [
            {
                slot: 0,
                kind: STARTER_FLASK_KIND,
                count: STARTER_FLASK_COUNT,
                durability: 0,
                durabilityMax: 0,
                experience: 0
            }
        ];
    }

    createPlayerToWorld(user, username, playername) {
        console.info('createPlayerToWorld');
        const self = this;

        this.block = true;
        user.playerName = playername;
        // SECURITY: one-time key the client hands to the gameserver
        // (CW_LOGIN_PLAYER) to claim this loaded player. It used to be
        // user.hash -- the AES-encrypted password blob for a password login,
        // and '' for a "remember me" token login. The gameserver keeps loaded
        // players in a map keyed by it for 5 minutes and accepts an empty
        // string, so anyone sending CW_LOGIN_PLAYER with '' in that window
        // took over a token-login player. A fresh random value per load
        // fixes that and stops sending password-derived data around.
        user.sessionHash = crypto.randomBytes(32).toString('hex');
        // FIX: was `this.user = user` -- see the `pendingLogins` comment in
        // the constructor for why stashing this on the shared instance
        // corrupted concurrent logins.
        this.pendingLogins.set(playername, user);
        const isCurrent = this.startLoginAttempt(user, playername);
        // Lets main.js's conn.onClose (userserver/js/main.js) find its way
        // back to this WorldHandler if the client disconnects mid-load, so
        // it can clean up this player's pendingLogins/playerCreateData
        // entries instead of leaking them -- see abandonPendingLogin() below.
        user.worldHandler = this;

        console.info('SENDING USERNAME: ' + username);
        console.info('SENDING PLAYER: ' + playername);

        const playerName = playername;
        const checkLoadDataFull = function (index, data) {
            if (!isCurrent()) return; // a newer attempt (or none) is pending
            if (data === null) {
                self.failPendingLogin(user, playerName);
                return;
            }
            const objData = self.playerCreateData[playerName];
            if (!objData) return; // the login was abandoned
            objData.count++;
            objData.data[index] = data;
            if (objData.count === 7) {
                self.playerSaveData[playerName] = 0;
                self.sendMessage(
                    new UserMessages.SendLoadPlayerData(
                        playerName,
                        objData.data
                    )
                );
                delete self.playerCreateData[playerName];
            } else {
                self.playerCreateData[playerName] = objData;
            }
        };

        DBLogic.loadPlayerUserInfo(user, function (username, data) {
            if (!isCurrent()) return;
            if (data === null) {
                self.failPendingLogin(user, playerName);
                return;
            }
            const objData = {};
            objData.data = new Array(7);
            objData.count = 0;

            self.playerCreateData[playerName] = objData;

            // FIX: was `self.user.hash` -- `user` is this call's own closure
            // parameter (unique per invocation), while `self.user` was the
            // shared instance field that a concurrent login could have already
            // overwritten by the time this async DB callback fires. Using the
            // closure-captured `user` makes this immune to that race.
            // Little bit of a workaround to marshal user data across.
            data.unshift(user.sessionHash);
            data.unshift(username);

            checkLoadDataFull(0, data);

            data = self.handleCreatePlayerInfo(playerName);
            checkLoadDataFull(1, data);

            data = self.handleCreatePlayerQuests(playerName);
            checkLoadDataFull(2, data);

            data = self.handleCreatePlayerAchievements(playerName);
            checkLoadDataFull(3, data);

            data = self.handleCreatePlayerInventory(playerName);
            checkLoadDataFull(4, data);

            // BANK -- account-level now; a brand-new character should see
            // whatever's already in the shared account bank (other characters
            // on this same account may already have items in it), not start
            // with an empty default the way a genuinely new inventory/
            // equipment loadout does. redis.js's loadUserBank() always calls
            // back (even for a brand-new account with no "bank" field yet,
            // defaulting to "[]") so this can't hang this create-handshake the
            // way handleCreatePlayerItems()'s synchronous "[]" never could
            // anyway, but the way loadItems()'s "silently skip if missing"
            // convention would have.
            DBLogic.loadUserBank(
                username,
                playerName,
                function (username, db_data) {
                    checkLoadDataFull(5, db_data);
                }
            );

            data = self.handleCreatePlayerItems(playerName);
            checkLoadDataFull(6, data);
        });
    }

    sendAuctionsToWorld(worldindex) {
        const self = this;
        if (!this.world) {
            console.warn('sendAuctionsToWorld - no world set.');
            return;
        }
        DBLogic.loadAuctions(this.world.key, function (key, db_data) {
            console.info('sendAuctionsToWorld: ' + JSON.stringify(db_data));
            self.sendMessage(new UserMessages.LoadPlayerAuctions(db_data));
        });
    }

    sendLooksToWorld(worldindex) {
        const self = this;
        if (!this.world) {
            console.warn('sendLooksToWorld - no world set.');
            return;
        }
        // db_data: the prices, an array of numbers.
        DBLogic.loadLooks(this.world.key, function (key, db_data) {
            self.sendMessage(new UserMessages.LoadPlayerLooks(db_data));
        });
    }

    sendGuildsToWorld() {
        const self = this;
        if (!this.world) {
            console.warn('sendGuildsToWorld - no world set.');
            return;
        }
        DBLogic.loadGuilds(this.world.key, function (key, json) {
            self.sendMessage(new UserMessages.LoadGuilds(json));
        });
    }

    sendBansToWorld(worldindex) {
        const self = this;
        if (!this.world) {
            console.warn('sendLooksToWorld - no world set.');
            return;
        }
        DBLogic.loadBans(function (db_data) {
            self.sendMessage(new UserMessages.LoadUserBans(db_data));
        });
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

    sendWorldSave() {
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
        this.SAVED_AUCTIONS = true;
        this.SAVED_LOOKS = true;
        this.SAVED_BANS = true;
        this.SAVED_GUILDS = true;
        this.send([Types.UserMessages.UW_WORLD_SAVE]);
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
            const saved = this.isWorldSaved();
            if (!saved && Date.now() < deadline) return;
            clearInterval(this.saveConfirmTimer);
            this.saveConfirmTimer = null;
            if (!saved) {
                this.savedWorldState(); // logs which part is still missing
                console.error(
                    'worldHandler: save requested by the gameserver did not finish in ' +
                        SAVE_CONFIRM_TIMEOUT_MS / 1000 + 's.'
                );
            }
            try {
                this.send([Types.UserMessages.UW_WORLD_SAVED, saved ? 1 : 0]);
            } catch (e) {
                console.error('UW_WORLD_SAVED send failed: ' + ((e && e.stack) || e));
            }
        }, SAVE_CONFIRM_POLL_MS);
    }

    isWorldSaved() {
        return (
            this.saveDoneReceived &&
            this.SAVED_GUILDS &&
            this.SAVED_PLAYERS &&
            this.SAVED_LOOKS &&
            this.SAVED_AUCTIONS &&
            this.SAVED_BANS
        );
    }

    savedWorldState() {
        console.info('WorldHandler, savedWorldState');
        console.info('SAVED_PLAYERS: ' + this.SAVED_PLAYERS);
        console.info('SAVED_LOOKS: ' + this.SAVED_LOOKS);
        console.info('SAVED_AUCTIONS: ' + this.SAVED_AUCTIONS);
        console.info('SAVED_BANS: ' + this.SAVED_BANS);
        console.info('SAVED_GUILDS: ' + this.SAVED_GUILDS);
        console.info('saveDoneReceived: ' + this.saveDoneReceived);
        return this.isWorldSaved();
    }

    sendPlayerToWorld(user, username, playername) {
        console.info('sendPlayerToWorld');
        const self = this;

        user.playerName = playername;
        // SECURITY: one-time key the client hands to the gameserver
        // (CW_LOGIN_PLAYER) to claim this loaded player. It used to be
        // user.hash -- the AES-encrypted password blob for a password login,
        // and '' for a "remember me" token login. The gameserver keeps loaded
        // players in a map keyed by it for 5 minutes and accepts an empty
        // string, so anyone sending CW_LOGIN_PLAYER with '' in that window
        // took over a token-login player. A fresh random value per load
        // fixes that and stops sending password-derived data around.
        user.sessionHash = crypto.randomBytes(32).toString('hex');
        // FIX: was `this.user = user` -- see the `pendingLogins` comment in
        // the constructor. This is the exact race from the reported bug:
        // Player A calls sendPlayerToWorld(), its DB load starts (async);
        // Player B calls sendPlayerToWorld() before A's DB load finishes and
        // overwrites `this.user`; when A's DB callback below finally runs,
        // `self.user.hash` would resolve to B's hash, not A's -- so A's
        // player data (and A's eventual WorldReady reply) got stamped with
        // B's identity, and the gameserver would reject A's real hash later.
        this.pendingLogins.set(playername, user);
        const isCurrent = this.startLoginAttempt(user, playername);
        // See the matching comment in createPlayerToWorld() above.
        user.worldHandler = this;

        console.info('SENDING USERNAME: ' + username);
        console.info('SENDING PLAYER: ' + playername);

        const checkLoadDataFull = function (index, db_data) {
            if (!isCurrent()) return; // a newer attempt (or none) is pending
            if (db_data === null) {
                self.failPendingLogin(user, playername);
                return;
            }
            const objData = self.playerLoadData[playername];
            if (!objData) return; // the login was abandoned
            objData.count++;
            objData.data[index] = db_data;
            if (objData.count === 7) {
                self.playerSaveData[playername] = 0;
                self.sendMessage(
                    new UserMessages.SendLoadPlayerData(
                        playername,
                        objData.data
                    )
                );
                delete self.playerLoadData[playername];
            } else {
                self.playerLoadData[playername] = objData;
            }
        };

        DBLogic.loadPlayerUserInfo(user, function (username, db_data) {
            if (!isCurrent()) return;
            if (db_data === null) {
                self.failPendingLogin(user, playername);
                return;
            }
            const objData = {};
            objData.data = new Array(7);
            objData.count = 0;

            self.playerLoadData[playername] = objData;

            // FIX: was `self.user.hash` -- see the FIX comment above this
            // function. `user` is this call's own closure parameter and can't
            // be clobbered by a concurrent login the way `self.user` could.
            // Little bit of a workaround to marshal user data across.
            db_data.unshift(user.sessionHash);
            db_data.unshift(username);
            checkLoadDataFull(0, db_data);

            // NOTE: `username` is required now (in addition to playername) --
            // DatabaseLogic.loadPlayerInfo() needs it to read gold_1 from the
            // shared account-level field (falling back to this character's own
            // legacy field if the account hasn't been combined) -- see
            // redis.js's loadPlayerInfo() REFACTOR comment.
            DBLogic.loadPlayerInfo(
                username,
                playername,
                function (playername, db_data) {
                    checkLoadDataFull(1, db_data);
                }
            );
            DBLogic.loadQuests(playername, function (playername, db_data) {
                checkLoadDataFull(2, db_data);
            });
            DBLogic.loadAchievements(playername, function (playername, db_data) {
                checkLoadDataFull(3, db_data);
            });
            // INVENTORY
            DBLogic.loadItems(
                playername,
                0,
                'inventory',
                function (playername, db_data) {
                    checkLoadDataFull(4, db_data);
                }
            );
            // BANK -- account-level now; see redis.js's loadUserBank() for why
            // this needs both `username` (the shared-bank key) and
            // `playername` (the legacy per-character fallback key, used if
            // migrateBankToUser() left this account on its old per-character
            // bank storage).
            DBLogic.loadUserBank(
                username,
                playername,
                function (username, db_data) {
                    checkLoadDataFull(5, db_data);
                }
            );
            // EQUIPMENT
            DBLogic.loadItems(
                playername,
                2,
                'equipment',
                function (playername, db_data) {
                    checkLoadDataFull(6, db_data);
                }
            );
        });
    }
}

export default WorldHandler;
