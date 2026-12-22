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

// Character handlers for a User (user.js): the character list, creating a
// character, and logging one into a gameserver. Mixed into User.prototype
// by user.js.

import { Types, Utils } from '../core/common.js';
import { DBLogic, worldHandlers, users } from '../core/context.js';
import { inviteRewardGems } from '../services/invites.js';
import { funnelCharacter } from '../services/funnel.js';
import { MAX_PLAYERS_PER_USER } from './limits.js';
import { findReservation } from '../world/reservations.js';
import { isProfaneName } from '../../shared/server/profanity.js';

// How long whenOutOfGame() waits, and how often it looks. (The userserver frees
// an account whose last save never arrives after 30s, playersaving.js.)
const OUT_OF_GAME_POLL_MS = 100;
const OUT_OF_GAME_TRIES = 350;

class PlayerSummary {
    constructor(index, db_player) {
        this.index = index;
        this.name = db_player.name;
        this.exp = db_player.exp;
        this.colors = db_player.colors;
        this.sprites = db_player.sprites;
    }

    toArray() {
        return [
            this.index,
            this.name,
            this.exp,
            this.colors[0],
            this.colors[1],
            this.sprites[0],
            this.sprites[1]
        ];
    }

    toString() {
        return this.toArray().join(',');
    }
}

class PlayerHandler {
    sendPlayers(db_players) {
        this.loadedUser = true;
        // The account's e-mail for the clients' settings window (set by
        // DBLogic.loadUserData on login, or handleCreateUser for a new account).
        this.connection.send([
            Types.UserMessages.UC_USER_INFO,
            this.email || '',
            this.isGuest ? 1 : 0,
            // Gems for each friend who joins from an invite (invites.js), for
            // the invite window's text.
            inviteRewardGems()
        ]);
        this.sendNotices();
        if (!Array.isArray(db_players)) {
            this.connection.send([Types.UserMessages.UC_PLAYER_SUM, '0']);
            return;
        }

        const sendMsg = [Types.UserMessages.UC_PLAYER_SUM, db_players.length];
        for (let i = 0; i < db_players.length; ++i) {
            const dbp = db_players[i];
            const playerSum = new PlayerSummary(i, dbp);
            this.players.push(playerSum);
            sendMsg.push(...playerSum.toArray());
        }
        this.connection.send(sendMsg);
    }

    handleCreatePlayer(message) {
        const self = this;
        const worldIndex = parseInt(message[0]);
        let name = Utils.sanitize(message[1]);

        const worldHandler = this.getWorldHandler(worldIndex);

        const tmpPlayer = { name };

        console.info('Starting Client/Server Handshake');

        tmpPlayer.name = tmpPlayer.name.substr(0, 16).trim();

        // Bad words in a character name are refused like any other invalid
        // name (moderation of player-made names: shared/server/profanity.js).
        if (!Utils.checkInputName(tmpPlayer.name) || isProfaneName(tmpPlayer.name)) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'invalidname']); // Fixed: was `user.`
            return;
        }

        if (this.players.length >= MAX_PLAYERS_PER_USER) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'maxplayers']);
            return;
        }

        // FIX: the world was only checked inside the createPlayer callback,
        // after the name had already been reserved and the player record
        // written -- a bad world index left a character that was never added
        // to the account, and its name could not be used again.
        if (!worldHandler) {
            // 'noserver' is a code both clients show ('noworldhandler' isn't).
            this.connection.send([Types.UserMessages.UC_ERROR, 'noserver']);
            this.connection.close('chosen world is offline');
            return;
        }

        if (!this.canEnterWorld(worldHandler)) return;
        if (this.lostWorld()) {
            this.refuseWhileLost();
            return;
        }

        // FIX: players.length only grows when the database answers, so several
        // create packets sent at once all passed the MAX_PLAYERS_PER_USER
        // check. One create at a time; after a successful one this connection
        // is on its way into the world, so it stays blocked.
        if (this.createPlayerPending || this.enteringWorld) return;
        this.createPlayerPending = true;
        this.enteringWorld = true; // see handleLoginPlayer

        const db_player = {
            name: tmpPlayer.name,
            map: 0,
            exp: 0,
            colors: [0, 0],
            sprites: [0, 0]
        };

        // FIX (character theft): the summary used to be pushed onto
        // this.players right here, BEFORE the database confirmed the name
        // was free -- and never removed when it wasn't. Creating a character
        // with an existing player's name failed with "playerexists" but left
        // that name in this account's list, and CU_LOGIN_PLAYER with its
        // index then loaded the other player's character (and the next save
        // added it to this account for good). Only add it once creation has
        // actually succeeded (see the callback below).

        console.info('self.player.name=' + db_player.name);

        try {
            this.whenOutOfGame(() => DBLogic.createPlayer(db_player.name, (playername, res) => {
                // FIX: getWorldHandler() can return null (worldIndex out of the
                // *currently connected* worldHandlers range -- format.js only
                // validates against the static maxWorldCount, not the live
                // connected-world count). That null wasn't checked here, unlike the
                // equivalent loginPlayer() path just below, which does guard it.
                // Once this async DB callback fired, `worldHandler.createPlayerToWorld`
                // threw an uncaught TypeError instead of reporting a clean error to
                // the client.
                if (!worldHandler) {
                    self.connection.send([
                        Types.UserMessages.UC_ERROR,
                        'noworldhandler'
                    ]);
                    return;
                }
                if (res) {
                    self.createdPlayer = playername; // until it is in the world
                    self.players.push(
                        new PlayerSummary(self.players.length, db_player)
                    );
                    funnelCharacter(self.name); // drop-off counters (funnel.js)
                    worldHandler.createPlayerToWorld(
                        self,
                        self.name,
                        playername
                    );
                } else {
                    self.createPlayerPending = false;
                    self.enteringWorld = false;
                    self.connection.send([
                        Types.UserMessages.UC_ERROR,
                        'playerexists'
                    ]);
                }
            }));
        } catch (e) {
            console.info('message=' + e.message);
            console.info('stack=' + e.stack);
        }
    }

    handleLoginPlayer(message) {
        console.info('user.handleLoginPlayer - called.');
        const worldIndex = parseInt(message[0]);
        const playerIndex = parseInt(message[1]);

        if (playerIndex < 0 || playerIndex >= this.players.length) return false;

        // SECURITY: one character into one world per login. Two CU_LOGIN_PLAYER
        // packets sent together (or one after entering a world, while this
        // connection was still open) loaded two characters of the same
        // account on two different gameservers, both claimable with the
        // connection's latest session key. Each gameserver only checks its
        // own players, so the account was in two worlds at once with one
        // shared bank -- withdraw it on both and the gold/items doubled when
        // both saved. Cleared only when a load fails (failPendingLogin, or
        // the character isn't on the account).
        if (this.enteringWorld || this.createPlayerPending) return;
        this.enteringWorld = true;

        const user = users.get(this.name);
        if (user) {
            const elapsedTime = Date.now() - user.loggedInDate;
            console.info(
                'user.handleLoginPlayer - elapsedTime: ' + elapsedTime
            );
            if (elapsedTime > 60000) {
                this.connection.send([Types.UserMessages.UC_ERROR, 'timeout']);
                this.connection.close('user elapsed time');
                return;
            }
        } else {
            this.connection.send([Types.UserMessages.UC_ERROR, 'loggedin']);
            this.connection.close('user logged in.');
            return;
        }

        this.loginPlayer(worldIndex, this.players[playerIndex]);
    }

    // The world one of this account's characters is still in after its
    // connection was lost (WU_PLAYER_LOST), if any.
    lostWorld() {
        return worldHandlers.find((wh) => wh.lostPlayers.has(this.name));
    }

    // The account's data is still in that world, so nothing else can be entered.
    refuseWhileLost() {
        this.connection.send([
            Types.UserMessages.UC_NOTICE,
            'Your last character is still in the world.',
            'Enter with that one to carry on where you were, or try again in a minute.'
        ]);
        this.connection.send([Types.UserMessages.UC_ERROR, 'loggedin']);
        this.connection.close('account still in game');
    }

    // Runs `enter` once no world has the account in game any more. SECURITY: a
    // login is let through while a lost player is still in the world; if they
    // leave it before a character is picked, their last save may still be on its
    // way to the database, and loading before that would bring back old data.
    whenOutOfGame(enter, tries = 0) {
        if (this.connection.isClosed) return;
        if (!worldHandlers.some((wh) => wh.loggedInUsers.has(this.name))) {
            enter();
            return;
        }
        if (tries >= OUT_OF_GAME_TRIES) {
            this.enteringWorld = false;
            this.createPlayerPending = false;
            this.connection.send([Types.UserMessages.UC_ERROR, 'servererror']);
            return;
        }
        setTimeout(() => this.whenOutOfGame(enter, tries + 1), OUT_OF_GAME_POLL_MS);
    }

    // worldIndex is the world id from UC_WORLDS (WorldHandler.worldId), not
    // a position in worldHandlers -- positions shift when a gameserver drops.
    getWorldHandler(worldIndex) {
        const worldHandler = worldHandlers.find(
            (wh) => wh.worldId === worldIndex && wh.world && wh.game_server
        );
        if (!worldHandler) {
            // The world went offline since the client got its list.
            console.info('getWorldHandler - no world with id ' + worldIndex);
            return null;
        }
        return worldHandler;
    }

    // Whether this account may enter that world now; if not, the player is told
    // why and disconnected.
    canEnterWorld(worldHandler) {
        const world = worldHandler.world;
        if (world.maxCount > 0 && world.count >= world.maxCount && !this.isAdmin) {
            this.connection.send([Types.UserMessages.UC_ERROR, 'full']);
            this.connection.close('world is full');
            return false;
        }
        // SECURITY: a character loaded into one world and not entered yet can
        // still be entered there, with the data it had then. Entering a second
        // world meanwhile put the account's shared bank in two worlds at once.
        const r = findReservation(this.name);
        if (r && r.worldKey !== world.key) {
            this.connection.send([
                Types.UserMessages.UC_NOTICE,
                'This account was just sent to another world.',
                'Enter that world again, or wait a few minutes to choose a different one.'
            ]);
            this.connection.send([Types.UserMessages.UC_ERROR, 'loggedin']);
            this.connection.close('account reserved by another world');
            return false;
        }
        return true;
    }

    loginPlayer(worldIndex, playerSummary) {
        console.info('user.loginPlayer - called');
        const worldHandler = this.getWorldHandler(worldIndex);

        const playerName = playerSummary.name;
        this.playerName = playerName;

        if (!worldHandler) {
            // The chosen world went offline. 'noserver' is a code both
            // clients show; the client used to be left waiting.
            console.info('No world Handler!');
            this.connection.send([Types.UserMessages.UC_ERROR, 'noserver']);
            this.connection.close('chosen world is offline');
            return true;
        }

        const lostWorld = this.lostWorld();
        if (lostWorld) {
            if (lostWorld === worldHandler && lostWorld.lostPlayers.get(this.name) === playerName)
                worldHandler.rejoinPlayer(this, this.name, playerName);
            else this.refuseWhileLost();
            return true;
        }

        if (!this.canEnterWorld(worldHandler)) return true;

        // FIX (defense in depth for the character-theft bug): nothing checked
        // that the character being loaded belongs to this account --
        // redis.loadPlayerInfo() loads p:<name> for whoever asks. Only send a
        // character to the world if it's in this account's saved player list.
        DBLogic.userOwnsPlayer(this.name, playerName, (owned) => {
            if (!owned) {
                console.warn(
                    'loginPlayer: ' + this.name + ' tried to load player ' +
                        playerName + ' which is not on their account.'
                );
                this.enteringWorld = false;
                this.connection.send([Types.UserMessages.UC_ERROR, 'servererror']);
                return;
            }
            this.whenOutOfGame(() => worldHandler.sendPlayerToWorld(this, this.name, playerName));
        });
        return true;
    }
}

export default PlayerHandler;
