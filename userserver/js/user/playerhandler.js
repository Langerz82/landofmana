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

// Character handlers for a User (user.js): creating a character, and
// logging one into a gameserver. Mixed into User.prototype by user.js.

import { Utils } from '../core/common.js';
import { sanitize } from '../core/sanitize.js';
import { DBLogic, worldHandlers, users } from '../core/context.js';
import { funnelCharacter } from '../services/funnel.js';
import { MAX_PLAYERS_PER_USER } from './limits.js';
import { SessionState } from './sessionstate.js';
import { findReservation } from '../world/reservations.js';
import { isProfaneName } from '../../shared/server/profanity.js';

// How long waitOutOfGame() waits, and how often it looks. (The userserver frees
// an account whose last save never arrives after 30s, playersaving.js.)
const OUT_OF_GAME_POLL_MS = 100;
const OUT_OF_GAME_TRIES = 350;
// How long after logging in a character must be chosen: as long as someone may
// sit at the login screen (app/connections.js). The settings, invite and password
// windows are open during it too.
const CHOOSE_WITHIN_MS = 30 * 60 * 1000;

class PlayerHandler {
    // [world id, name]: creates a character and sends it into that world.
    async handleCreatePlayer(message) {
        const worldHandler = this.getWorldHandler(parseInt(message[0]));
        const name = sanitize(message[1]).substr(0, 16).trim();

        // Bad words in a character name are refused like any other invalid
        // name (moderation of player-made names: shared/server/profanity.js).
        if (!Utils.checkInputName(name) || isProfaneName(name)) {
            this.sendError('invalidname');
            return;
        }
        if (this.players.length >= MAX_PLAYERS_PER_USER) {
            this.sendError('maxplayers');
            return;
        }
        if (!worldHandler) {
            this.refuseOfflineWorld();
            return;
        }
        if (!this.canEnterWorld(worldHandler)) return;
        if (this.lostWorld()) {
            this.refuseWhileLost();
            return;
        }
        // One at a time; after one that worked, this connection is on its way
        // into the world, so it stays blocked.
        if (this.state !== SessionState.CHOOSING) return;
        this.moveTo(SessionState.CREATING);

        console.info('handleCreatePlayer: ' + name);
        try {
            if (!(await this.waitOutOfGame())) return;
            if (!(await DBLogic.createPlayer(name))) {
                this.backToChoosing();
                this.sendError('playerexists');
                return;
            }
        } catch (err) {
            console.error('handleCreatePlayer ' + name + ': ' + err);
            this.backToChoosing();
            this.sendError('servererror');
            return;
        }
        this.createdPlayer = name; // until it is in the world
        // SECURITY: listed only now that the name is known to be free. A name in
        // this list can be logged in to.
        this.addPlayerSummary({ name, exp: 0, colors: [0, 0], sprites: [0, 0] });
        funnelCharacter(this.name); // drop-off counters (funnel.js)
        worldHandler.createPlayerToWorld(this, this.name, name);
    }

    // [world id, index in the character list]
    async handleLoginPlayer(message) {
        const player = this.players[parseInt(message[1])];
        if (!player) return;

        // SECURITY: one character into one world per login. Two CU_LOGIN_PLAYER
        // packets sent together would load two characters of the same account on
        // two gameservers, with one shared bank: whatever was taken out of it on
        // both would be doubled when both saved.
        if (this.state !== SessionState.CHOOSING) return;
        this.moveTo(SessionState.ENTERING);

        if (users.get(this.name) !== this) {
            this.sendError('loggedin');
            this.connection.close('user logged in.');
            return;
        }
        if (Date.now() - this.loggedInDate > CHOOSE_WITHIN_MS) {
            this.sendError('timeout');
            this.connection.close('user elapsed time');
            return;
        }
        await this.loginPlayer(parseInt(message[0]), player.name);
    }

    async loginPlayer(worldIndex, playerName) {
        this.playerName = playerName;
        console.info('loginPlayer: ' + this.name + ' / ' + playerName);
        const worldHandler = this.getWorldHandler(worldIndex);
        if (!worldHandler) {
            this.refuseOfflineWorld();
            return;
        }

        const lostWorld = this.lostWorld();
        if (lostWorld) {
            if (lostWorld === worldHandler && lostWorld.lostPlayers.get(this.name) === playerName)
                worldHandler.rejoinPlayer(this, this.name, playerName);
            else this.refuseWhileLost();
            return;
        }
        if (!this.canEnterWorld(worldHandler)) return;

        // SECURITY: the character must be in this account's saved list
        // (loadPlayerInfo() loads any character for whoever asks).
        try {
            if (!(await DBLogic.userOwnsPlayer(this.name, playerName)))
                throw new Error(playerName + ' is not on the account');
            if (!(await this.waitOutOfGame())) return;
        } catch (err) {
            console.warn('loginPlayer: ' + this.name + ': ' + err);
            this.backToChoosing();
            this.sendError('servererror');
            return;
        }
        worldHandler.sendPlayerToWorld(this, this.name, playerName);
    }

    // The world one of this account's characters is still in after its
    // connection was lost (WU_PLAYER_LOST), if any.
    lostWorld() {
        return worldHandlers.find((wh) => wh.lostPlayers.has(this.name));
    }

    // The account's data is still in that world, so nothing else can be entered.
    refuseWhileLost() {
        this.sendNotice(
            'Your last character is still in the world.',
            'Enter with that one to carry on where you were, or try again in a minute.'
        );
        this.sendError('loggedin');
        this.connection.close('account still in game');
    }

    // The chosen world went offline since the client got its list.
    refuseOfflineWorld() {
        this.sendError('noserver');
        this.connection.close('chosen world is offline');
    }

    // Resolves to true once no world has the account in game any more, or to
    // false if the client left or it took too long (the client has been told).
    // SECURITY: a login is let through while a lost player is still in the world;
    // if they leave it before a character is picked, their last save may still be
    // on its way to the database, and loading before that would bring back old
    // data. The link to the world they are in may also drop meanwhile: they are
    // still in it (reservations.js inGame). When it is back, the gameserver says
    // who is there just after, so a wait only ends at the second look in a row
    // that finds them out.
    async waitOutOfGame() {
        let wasOut = true;
        for (let tries = 0; ; tries++) {
            if (this.connection.isClosed) return false;
            const isOut = !this.isInAnyWorld() && !findReservation(this.name)?.inGame;
            if (isOut && wasOut) return true;
            wasOut = isOut;
            if (tries >= OUT_OF_GAME_TRIES) {
                this.backToChoosing();
                this.sendError('servererror');
                return false;
            }
            await new Promise((resolve) => setTimeout(resolve, OUT_OF_GAME_POLL_MS));
        }
    }

    // worldIndex is the world id from UC_WORLDS (WorldHandler.worldId), not
    // a position in worldHandlers -- positions shift when a gameserver drops.
    getWorldHandler(worldIndex) {
        const worldHandler = worldHandlers.find(
            (wh) => wh.worldId === worldIndex && wh.world && wh.game_server
        );
        if (!worldHandler) {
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
            this.sendError('full');
            this.connection.close('world is full');
            return false;
        }
        // SECURITY: a character loaded into one world and not entered yet can
        // still be entered there, with the data it had then. Entering a second
        // world meanwhile would put the account's shared bank in two worlds at
        // once.
        const r = findReservation(this.name);
        if (r && r.worldKey !== world.key) {
            this.sendNotice(
                'This account was just sent to another world.',
                'Enter that world again, or wait a few minutes to choose a different one.'
            );
            this.sendError('loggedin');
            this.connection.close('account reserved by another world');
            return false;
        }
        return true;
    }
}

export default PlayerHandler;
