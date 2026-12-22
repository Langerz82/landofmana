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

// One connected gameserver: its login, the packet check and dispatch, and
// sending. The handlers it dispatches to live beside it:
//   playerloading.js  loading (or creating) a character into the world
//   playersaving.js   character saves, players entering and leaving
//   worlddata.js      auctions, guilds, appearance prices, bans
//   worldsaving.js    whole-world saves and shutdown
// and are mixed into WorldHandler.prototype at the bottom of this file, so
// they share this object's state.

import { Types } from '../core/common.js';
import { MainConfig, worldHandlers, removeWorldHandler } from '../core/context.js';
import { mixin } from '../core/mixin.js';
import worldUserProtocol from '../net/protocol.js';
import { checkWithReason, logRejectedPacket } from '../net/rejectlog.js';
import { safeCompare } from '../user/security.js';
import Leaderboard from './leaderboard.js';
import { holdInGame, clearHeldPlayers } from './reservations.js';
import PlayerLoading from './playerloading.js';
import PlayerSaving from './playersaving.js';
import WorldData from './worlddata.js';
import WorldSaving from './worldsaving.js';

// Highest world id handed out (net/format.js accepts 0..10 for the world
// number in CU_LOGIN_PLAYER / CU_CREATE_PLAYER).
const MAX_WORLD_ID = 10;

// What an authenticated gameserver may send, and the method that handles it.
const UM = Types.UserMessages;
const HANDLERS = new Map([
    [UM.WU_UPDATE_PLAYER_COUNT, 'handleUpdatePlayerCount'],
    [UM.WU_SAVE_PLAYER_DATA, 'handleSavePlayerData'],
    [UM.WU_PLAYER_LOGGED_IN, 'handlePlayerLoggedIn'],
    [UM.WU_SAVE_PLAYERS_LIST, 'handleSavePlayersList'],
    [UM.WU_PLAYER_LOADED, 'handlePlayerLoaded'],
    [UM.WU_PLAYER_LOST, 'handlePlayerLost'],
    [UM.WU_REJOIN_FAILED, 'handleRejoinFailed'],
    [UM.WU_SAVE_PLAYER_AUCTIONS, 'handleSavePlayerAuctions'],
    [UM.WU_SAVE_PLAYER_LOOKS, 'handleSavePlayerLooks'],
    [UM.WU_SAVE_USER_BANS, 'handleSaveUserBans'],
    [UM.WU_ADD_PLAYER_GOLD, 'handleAddPlayerGold'],
    [UM.WU_SAVE_GUILDS, 'handleSaveGuilds'],
    [UM.WU_WORLD_SAVE_REQUEST, 'handleWorldSaveRequest'],
    [UM.WU_WORLD_SAVE_DONE, 'handleWorldSaveDone']
]);

class WorldHandler {
    constructor(connection) {
        this.connection = connection;
        this.world = null;

        this.SAVED_AUCTIONS = false;
        this.SAVED_LOOKS = false;
        this.SAVED_BANS = false;
        this.SAVED_GUILDS = true;
        // Set when the gameserver sends WU_WORLD_SAVE_DONE after the saves
        // answering our last UW_WORLD_SAVE; cleared by sendWorldSave().
        this.saveDoneReceived = false;
        // Character saves received but not yet written (playersaving.js).
        this.playerSavesInFlight = 0;
        // Something the last UW_WORLD_SAVE asked for could not be written.
        this.saveFailed = false;
        // Characters with a save this session whose last one, sent at logout,
        // has not been written yet.
        this.playerSaveData = {};
        this.playerLoadData = {};
        this.playerCreateData = {};
        this.loggedInUsers = new Map();
        // username -> character still in that world after its connection was
        // lost; its player may come back to it (playerloading.js rejoinPlayer()).
        this.lostPlayers = new Map();

        // FIX: this WorldHandler instance is a singleton shared by every
        // player logging into this world (one instance per connected
        // gameserver -- see core/context.js's `worldHandlers`), not one per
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

        this.listener = (message) => this._onMessage(message);
        this.connection.listen(this.listener);
    }

    _onMessage(message) {
        if (MainConfig && MainConfig.debug) console.info('recv[0]=' + message);
        const action = parseInt(message[0]);
        if (!action) return;

        // FIX: was `this.connection.close(...)` -- this listener handles
        // every WU_* message a connected gameserver sends on its link to
        // this userserver (see app/connections.js,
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

        if (action === UM.WU_GAMESERVER_INFO) {
            this.handleGameServerInfo(message);
            return;
        }

        // Nothing else is accepted before the password check has passed.
        if (!this.game_server) return;

        const handler = HANDLERS.get(action);
        if (handler) this[handler](message);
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

    // The gameserver's link closed; reason is socket.io's.
    release(reason) {
        console.info('worldHandler released.');
        // Unless the gameserver disconnected on purpose (it saved and is closing),
        // its players may still be in game there while it tries to reconnect.
        if (this.world && reason !== 'client namespace disconnect' && reason !== 'server namespace disconnect') {
            for (const username of this.loggedInUsers.keys()) holdInGame(username, this.world.key);
        }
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
        this.lostPlayers.clear();
        // Tell anyone still waiting to get in.
        for (const [name, user] of [...this.pendingLogins])
            this.failPendingLogin(user, name, 'gameserver link closed');
        this.pendingLogins.clear();
        // FIX: `delete this;` is a no-op -- delete only removes properties
        // from an object via a property reference; `this` itself isn't a
        // deletable binding, so this line never did anything. Removed.
    }

    handleGameServerInfo(msg) {
        // FIX: this used to log the whole message, including the
        // gameserver's password (msg[5]).
        console.info('handleGameServerInfo: world ' + msg[0]);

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

        // The same gameserver on a new link, before its old one was noticed to be
        // dead: this one replaces it.
        for (const old of worldHandlers.slice()) {
            const w = old.world;
            if (old === this || !w) continue;
            if (w.key !== world.key) continue;
            if (w.ipAddress !== world.ipAddress || w.port !== world.port) {
                console.error(
                    '*** Worlds "' + w.name + '" and "' + world.name + '" both use world_key "' + world.key +
                        '". They overwrite each other\'s auctions, guilds and looks, and items can be ' +
                        'duplicated. Give each gameserver its own world_key in its config.json. ***'
                );
                continue;
            }
            console.warn('World "' + w.name + '" reconnected; dropping its old link.');
            old.release();
            old.world = null;
            removeWorldHandler(old);
            old.connection.disconnect();
        }
        clearHeldPlayers(world.key);

        this.world = world;
        // Only now, authenticated, does this handler become a selectable
        // world (see attachWorldListener in app/connections.js).
        if (!worldHandlers.includes(this)) worldHandlers.push(this);
        console.info('World "' + world.name + '" registered as world id ' + this.worldId);

        this.sendAuctionsToWorld();
        this.sendLooksToWorld();
        this.sendBansToWorld();
        this.sendGuildsToWorld();
        Leaderboard.sendToWorld(this);
    }

    handleUpdatePlayerCount(msg) {
        this.world.count = parseInt(msg[0]);
        this.world.maxCount = parseInt(msg[1]);
    }
}

mixin(WorldHandler, PlayerLoading, PlayerSaving, WorldData, WorldSaving);

export default WorldHandler;
