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
import { inBackground } from '../core/background.js';
import UserMessages from '../net/usermessage.js';
import { reserveLoaded } from './reservations.js';
import { trackLoad, loadTaken } from './loadcredits.js';

// Every new character starts with STARTER_FLASK_COUNT small health flasks
// ("Flask +500 HP", shared/data/items2.json id 34) on shortcut 1.
const STARTER_FLASK_KIND = 34;
const STARTER_FLASK_COUNT = 10;
// ...and Deadly Attack (shared/data/skills2.json index 2) on shortcut 2, so
// the guide's skills lesson (Guide Aria, map1) can point straight at it.
const STARTER_SKILL = 2;

// The gameserver refuses some loads (a banned account, one already in game)
// without an answer; the client is told after this long.
const LOAD_ANSWER_MS = 15 * 1000;

// What a brand-new character starts with. The same shape
// DatabaseLogic.loadPlayerInfo() gives for an existing one (see
// database/storageformat.js).
function newPlayerInfo(playername, bankGold) {
    return {
        name: playername,
        map: { mapIndex: 0, x: 0, y: 0, orientation: 0 },
        stats: { attack: 2, defense: 2, health: 2, energy: 2, luck: 2, free: 0 },
        exps: {
            base: 0, attack: 0, defense: 0, move: 0, sword: 0,
            bow: 0, hammer: 0, axe: 0, logging: 0, mining: 0
        },
        gold: 0,
        bankGold, // the account's: its other characters may have filled it
        skills: [0, 0, 0, 0, 0, 0, 0],
        pStats: { pvpKills: 0, pvpDeaths: 0 },
        sprites: { armor: 77, weapon: 0, archerArmor: 151, archerWeapon: 50 },
        colors: [0, 0],
        // Shortcut 1 (slot 0): the starter flasks (type 1 = item, id =
        // item kind), see newPlayerInventory(). Shortcut 2
        // (slot 1): Deadly Attack (type 2 = skill, id = skill index).
        shortcuts: {
            0: [0, 1, STARTER_FLASK_KIND],
            1: [1, 2, STARTER_SKILL]
        },
        completeQuests: {},
        tutorialTips: [],
        // Tells the gameserver this character is brand new, so it can
        // drop a guild place left by a deleted character of the same name
        // (guildmanager.js dropStaleMembership). Not saved.
        created: 1
    };
}

// STARTER_FLASK_COUNT small health flasks in slot 0; consumables have no
// durability.
const newPlayerInventory = () => [
    {
        slot: 0,
        kind: STARTER_FLASK_KIND,
        count: STARTER_FLASK_COUNT,
        durability: 0,
        durabilityMax: 0,
        experience: 0
    }
];

export default class PlayerLoading {
    // A character's data in UW_LOAD_PLAYER_DATA: [account, info, quests,
    // achievements, inventory, bank, equipment]. The two methods below give all
    // but the first.

    // An existing character: everything comes from the database.
    sendPlayerToWorld(user, username, playername) {
        console.debug('sendPlayerToWorld');
        inBackground(
            this.loadIntoWorld(user, username, playername, (credits) =>
                Promise.all([
                    // `username` is needed too: the account's shared bank gold is
                    // part of the character's data.
                    DBLogic.loadPlayerInfo(username, playername, credits),
                    DBLogic.loadQuests(playername),
                    DBLogic.loadAchievements(playername),
                    DBLogic.loadItems(playername, 'inventory'),
                    // The bank belongs to the account; `playername` is for accounts
                    // still on per-character banks (see DBLogic.loadUserBank()).
                    DBLogic.loadUserBank(username, playername),
                    DBLogic.loadItems(playername, 'equipment')
                ])
            ),
            'sendPlayerToWorld ' + playername
        );
    }

    // A brand-new character: starting data, except the bank and its gold -- those
    // belong to the account, so its other characters may have filled them.
    createPlayerToWorld(user, username, playername) {
        console.debug('createPlayerToWorld');
        inBackground(
            this.loadIntoWorld(user, username, playername, async () => {
                const [bankGold, bank] = await Promise.all([
                    DBLogic.loadBankGold(username),
                    DBLogic.loadUserBank(username, playername)
                ]);
                return [
                    newPlayerInfo(playername, bankGold),
                    [], // quests
                    [], // achievements
                    newPlayerInventory(),
                    bank,
                    [] // equipment
                ];
            }),
            'createPlayerToWorld ' + playername
        );
    }

    // The load both of the above share: collects the character's data and sends
    // it to the gameserver. A database error abandons the login.
    //
    // Everything is kept per character name (pendingLogins), or in this call,
    // never on the shared WorldHandler: two players logging in at once would
    // overwrite each other.
    async loadIntoWorld(user, username, playername, loadRest) {
        if (user.connection.isClosed) {
            // gone while its character was looked up
            this.dropCreatedPlayer(user, playername);
            return;
        }
        const isCurrent = this.startLoginAttempt(user, playername);
        // (gone since the player chose it)
        if (this.connection.isClosed) {
            this.failPendingLogin(user, playername, 'the gameserver is gone', 'noserver');
            user.connection.close('chosen world is offline');
            return;
        }
        console.info('loading ' + username + ' / ' + playername);

        const credits = trackLoad(username, playername);
        let data;
        try {
            const fallback = { gems: user.gems, looks: user.looks };
            const account = await DBLogic.loadPlayerUserInfo(username, fallback, credits);
            if (!isCurrent()) return; // a newer attempt (or none) is pending
            // The username and session key travel at the front of the account's part.
            data = [[username, user.sessionHash, ...account], ...(await loadRest(credits))];
        } catch (err) {
            if (isCurrent()) this.failPendingLogin(user, playername, 'database error: ' + err);
            return;
        }
        if (!isCurrent()) return;
        // From here the character can be entered on that world.
        if (this.world) reserveLoaded(username, this.world.key);
        this.sendMessage(new UserMessages.SendLoadPlayerData(playername, data));
        user.loginAttempt.sent = true;
        this.expectAnswer(user, playername, isCurrent);
    }

    expectAnswer(user, playername, isCurrent) {
        setTimeout(() => {
            if (isCurrent()) this.failPendingLogin(user, playername, 'no answer from the gameserver');
        }, LOAD_ANSWER_MS).unref();
    }

    // Back into a character that never left the world (WU_PLAYER_LOST): only a
    // new key for it, nothing is loaded.
    rejoinPlayer(user, username, playername) {
        const isCurrent = this.startLoginAttempt(user, playername);
        this.send([Types.UserMessages.UW_PLAYER_REJOIN, username, playername, user.sessionHash]);
        user.loginAttempt.sent = true;
        this.expectAnswer(user, playername, isCurrent);
    }

    // They left the world just before that arrived: an ordinary login.
    async handleRejoinFailed(msg) {
        const [username, playername] = msg;
        const user = this.pendingLogins.get(playername);
        if (!user || user.name !== username) return;
        this.pendingLogins.delete(playername);
        if (await user.waitOutOfGame()) this.sendPlayerToWorld(user, username, playername);
    }

    handlePlayerLoaded(msg) {
        console.debug('handlePlayerLoaded');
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
        // The answer to an earlier login's load: this one is still being read.
        if (!user.loginAttempt.sent) return;
        this.pendingLogins.delete(playerName);
        loadTaken(user.name);
        user.createdPlayer = null; // theirs, from the first save on

        this.sendClient(
            user,
            new UserMessages.WorldReady(user, protocol, address, port)
        );
    }

    // Forgets a login that got no further than this server: its client left
    // (app/connections.js calls this for every one that does), or it failed. Does
    // nothing for a player who already finished loading.
    // `user`: only that connection's (another may be loading the same character).
    abandonPendingLogin(playername, user) {
        const pending = this.pendingLogins.get(playername);
        if (!pending || (user && pending !== user)) return;

        console.info(
            'abandonPendingLogin: clearing pending login for ' + playername
        );
        this.pendingLogins.delete(playername);
        this.dropCreatedPlayer(pending, playername);
    }

    // A new character that never got into the world: frees its name, also for
    // the player who just chose it.
    dropCreatedPlayer(user, playername) {
        if (user.createdPlayer !== playername) return;
        user.createdPlayer = null;
        user.players = user.players.filter((p) => p.name !== playername);
        inBackground(DBLogic.releasePlayerNameLock(playername), 'releasePlayerNameLock');
    }

    // Marks the start of one load of `playername` for `user`, and returns a
    // check that is true only while that same load is still the pending
    // one: the database's answers to a load that was abandoned can still arrive
    // after the player has started a new one.
    startLoginAttempt(user, playername) {
        const attempt = {};
        user.loginAttempt = attempt;
        user.playerName = playername;
        // SECURITY: one-time key the client hands to the gameserver
        // (CW_LOGIN_PLAYER) to claim this loaded player. A fresh random value per
        // load, nothing derived from the password.
        user.sessionHash = crypto.randomBytes(32).toString('hex');
        // Lets the connection's onClose (app/connections.js) find its way back
        // here if the client disconnects mid-load.
        user.worldHandler = this;
        this.pendingLogins.set(playername, user);
        return () =>
            this.pendingLogins.get(playername) === user &&
            user.loginAttempt === attempt;
    }

    // This login can't go on: drops the half-loaded state and tells the client,
    // which can try again.
    failPendingLogin(user, playername, reason = 'database error', code = 'servererror') {
        if (!this.pendingLogins.has(playername)) return; // already handled
        console.error(
            'WorldHandler: loading ' + playername + ' failed (' + reason + ') -- login abandoned.'
        );
        this.abandonPendingLogin(playername);
        user.backToChoosing();
        user.connection.send([Types.UserMessages.UC_ERROR, code]);
    }
}
