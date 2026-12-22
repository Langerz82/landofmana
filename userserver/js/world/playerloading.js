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

// Loading a character into a world, for a WorldHandler (worldhandler.js):
// collects the character's data (or a new character's starting data), sends
// it to the gameserver, and tells the player once the gameserver has it.
// Mixed into WorldHandler.prototype by worldhandler.js.

import crypto from 'crypto';
import { Types } from '../core/common.js';
import { DBLogic } from '../core/context.js';
import UserMessages from '../net/usermessage.js';
import { reserveLoaded } from './reservations.js';

// Every new character starts with STARTER_FLASK_COUNT small health flasks
// ("Flask +500 HP", shared/data/items2.json id 34) on shortcut 1.
const STARTER_FLASK_KIND = 34;
const STARTER_FLASK_COUNT = 10;
// ...and Deadly Attack (shared/data/skills2.json index 2) on shortcut 2, so
// the guide's skills lesson (Guide Aria, map1) can point straight at it.
const STARTER_SKILL = 2;

// The pieces of a character's data, by position in UW_LOAD_PLAYER_DATA.
const PIECE = {
    USER: 0,
    INFO: 1,
    QUESTS: 2,
    ACHIEVEMENTS: 3,
    INVENTORY: 4,
    BANK: 5,
    EQUIPMENT: 6
};
const PIECE_COUNT = 7;

// The gameserver refuses some loads (a banned account, one already in game)
// without an answer; the client is told after this long.
const LOAD_ANSWER_MS = 15 * 1000;

export default class PlayerLoading {
    // An existing character: everything comes from the database.
    sendPlayerToWorld(user, username, playername) {
        console.info('sendPlayerToWorld');
        this.startPlayerLoad(user, username, playername, this.playerLoadData, (username, piece) => {
            // `username` is needed too: the account's shared bank gold is part
            // of the character's data.
            DBLogic.loadPlayerInfo(username, playername, (playername, data) => piece(PIECE.INFO, data));
            DBLogic.loadQuests(playername, (playername, data) => piece(PIECE.QUESTS, data));
            DBLogic.loadAchievements(playername, (playername, data) => piece(PIECE.ACHIEVEMENTS, data));
            DBLogic.loadItems(playername, 0, 'inventory', (playername, data) => piece(PIECE.INVENTORY, data));
            // The bank belongs to the account; `playername` is for accounts
            // still on per-character banks (see DBLogic.loadUserBank()).
            DBLogic.loadUserBank(username, playername, (username, data) => piece(PIECE.BANK, data));
            DBLogic.loadItems(playername, 2, 'equipment', (playername, data) => piece(PIECE.EQUIPMENT, data));
        });
    }

    // A brand-new character: starting data, except the bank -- that belongs
    // to the account, so other characters may already have items in it.
    createPlayerToWorld(user, username, playername) {
        console.info('createPlayerToWorld');
        this.startPlayerLoad(user, username, playername, this.playerCreateData, (username, piece) => {
            piece(PIECE.INFO, this.handleCreatePlayerInfo(playername));
            piece(PIECE.QUESTS, this.handleCreatePlayerQuests(playername));
            piece(PIECE.ACHIEVEMENTS, this.handleCreatePlayerAchievements(playername));
            piece(PIECE.INVENTORY, this.handleCreatePlayerInventory(playername));
            DBLogic.loadUserBank(username, playername, (username, data) => piece(PIECE.BANK, data));
            piece(PIECE.EQUIPMENT, this.handleCreatePlayerItems(playername));
        });
    }

    // The load handshake both of the above share: collects the PIECE_COUNT
    // pieces of a character's data in `loads` (this.playerLoadData or
    // this.playerCreateData, by character name) and sends them to the
    // gameserver once they are all there. The account's own piece is loaded
    // here first; loadPieces(username, piece) then supplies the rest, each
    // with piece(index, data) -- null means a database error, which abandons
    // the login.
    //
    // Everything is kept per character name, or in this call's own closure,
    // never on the shared WorldHandler: two players logging in at once used
    // to overwrite each other (see `pendingLogins` in worldhandler.js).
    startPlayerLoad(user, username, playername, loads, loadPieces) {
        if (user.connection.isClosed) {
            // gone while its character was looked up
            this.dropCreatedPlayer(user, playername);
            return;
        }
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
        this.pendingLogins.set(playername, user);
        const isCurrent = this.startLoginAttempt(user, playername);
        // Lets the connection's onClose (app/connections.js) find its way
        // back to this WorldHandler if the client disconnects mid-load, to
        // clean up what this load left -- see abandonPendingLogin() below.
        user.worldHandler = this;
        // FIX: the player waited LOAD_ANSWER_MS for a world that had just gone.
        if (this.connection.isClosed) {
            this.failPendingLogin(user, playername, 'the gameserver is gone', 'noserver');
            user.connection.close('chosen world is offline');
            return;
        }

        console.info('SENDING USERNAME: ' + username);
        console.info('SENDING PLAYER: ' + playername);

        const piece = (index, data) => {
            if (!isCurrent()) return; // a newer attempt (or none) is pending
            if (data === null) {
                this.failPendingLogin(user, playername);
                return;
            }
            const load = loads[playername];
            if (!load) return; // the login was abandoned
            load.data[index] = data;
            if (++load.count < PIECE_COUNT) return;
            // From here the character can be entered on that world.
            if (this.world) reserveLoaded(username, this.world.key);
            this.sendMessage(new UserMessages.SendLoadPlayerData(playername, load.data));
            delete loads[playername];
            setTimeout(() => {
                if (isCurrent()) this.failPendingLogin(user, playername, 'no answer from the gameserver');
            }, LOAD_ANSWER_MS).unref();
        };

        DBLogic.loadPlayerUserInfo(user, (username, data) => {
            if (!isCurrent()) return;
            if (data === null) {
                this.failPendingLogin(user, playername);
                return;
            }
            loads[playername] = { data: new Array(PIECE_COUNT), count: 0 };
            // The username and session key travel at the front of the
            // account's piece.
            piece(PIECE.USER, [username, user.sessionHash, ...data]);
            loadPieces(username, piece);
        });
    }

    // Back into a character that never left the world (WU_PLAYER_LOST): only a
    // new key for it, nothing is loaded.
    rejoinPlayer(user, username, playername) {
        user.playerName = playername;
        user.sessionHash = crypto.randomBytes(32).toString('hex');
        user.worldHandler = this;
        this.pendingLogins.set(playername, user);
        const isCurrent = this.startLoginAttempt(user, playername);
        this.send([Types.UserMessages.UW_PLAYER_REJOIN, username, playername, user.sessionHash]);
        setTimeout(() => {
            if (isCurrent()) this.failPendingLogin(user, playername, 'no answer from the gameserver');
        }, LOAD_ANSWER_MS).unref();
    }

    // They left the world just before that arrived: an ordinary login.
    handleRejoinFailed(msg) {
        const [username, playername] = msg;
        const user = this.pendingLogins.get(playername);
        if (!user || user.name !== username) return;
        this.pendingLogins.delete(playername);
        user.whenOutOfGame(() => this.sendPlayerToWorld(user, username, playername));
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
        user.createdPlayer = null; // theirs, from the first save on

        this.sendClient(
            user,
            new UserMessages.WorldReady(user, protocol, address, port)
        );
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
    // app/connections.js's conn.onClose calls this for every disconnecting client so
    // any login that was abandoned mid-load gets cleared out immediately
    // instead of leaking.
    //
    // Called for every disconnect, so it does nothing for a player who already
    // finished loading; playerSaveData belongs to playersaving.js.
    // `user`: only that connection's (another may be loading the same character).
    abandonPendingLogin(playername, user) {
        const pending = this.pendingLogins.get(playername);
        if (!pending || (user && pending !== user)) return;

        console.info(
            'abandonPendingLogin: clearing pending login for ' + playername
        );
        this.pendingLogins.delete(playername);
        delete this.playerLoadData[playername];
        delete this.playerCreateData[playername];
        this.dropCreatedPlayer(pending, playername);
    }

    // A new character that never got into the world. FIX: its name stayed taken
    // for several minutes, also for the player who had just chosen it.
    dropCreatedPlayer(user, playername) {
        if (user.createdPlayer !== playername) return;
        user.createdPlayer = null;
        user.players = user.players.filter((p) => p.name !== playername);
        DBLogic.releasePlayerNameLock(playername);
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
    failPendingLogin(user, playername, reason = 'database error', code = 'servererror') {
        if (!this.pendingLogins.has(playername)) return; // already handled
        console.error(
            'WorldHandler: loading ' + playername + ' failed (' + reason + ') -- login abandoned.'
        );
        this.abandonPendingLogin(playername);
        if (user) {
            // The client may try again (see handleLoginPlayer).
            user.enteringWorld = false;
            user.createPlayerPending = false;
        }
        if (user && user.connection) {
            user.connection.send([Types.UserMessages.UC_ERROR, code]);
        }
    }

    handleCreatePlayerInfo(playername) {
        console.info('handleCreatePlayerInfo');
        // Same object shape DatabaseLogic.loadPlayerInfo() hands back for an
        // existing character (see database/storageformat.js).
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
}
