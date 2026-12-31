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

// The account/player data layer: every database call in the userserver goes
// through this one object (core/context.js's DBLogic). It is one class
// written across several files, which are mixed into its prototype below, so
// they all share `this` and call each other's methods directly:
//
//   logic/    the game rules on stored data -- registration and login, caps,
//             bans, invites, locks
//     accountlogic.js      registering, passwords, gems, notices
//     characterlogic.js    character list, creating a character, gold, bank
//     worldlogic.js        auctions, prices, guilds, bans, ranking stats
//     accesslogic.js       remember-me tokens and invite codes
//     maintenancelogic.js  the console's data maintenance commands
//   storage/  which collections and fields hold what, and how values are
//             encoded (storageformat.js)
//     accountstore.js, characterstore.js, worldstore.js, accessstore.js,
//     funnelstore.js, shopstore.js
//
// logic/ reaches the database only through storage/, and storage/ uses only
// the generic calls of the database handler (redis/redis.js: records, values,
// sets, sorted sets, batches), which knows nothing about the game. Another
// database would replace that handler and leave the rest alone.
//
// Every call that reaches the database returns a promise, rejected on a
// database error -- so "not found", "taken" and "refused" are return values,
// and an error is never mistaken for one of them. It knows nothing of
// connections or packets: user/ and world/ decide what a client or gameserver
// is told. Work nobody waits for goes through core/background.js.
//
// Collections: user, player, invite, worldLooks, bans, funnelDay,
// funnelAccount, gemOrder (records); worldAuctions, worldGuilds, loginToken,
// playerNameLock, crazyGamesUser (values); usernames, playerNames,
// userLoginTokens, renameEmailQueue, worldAuctionsLegacy, funnelVisitors,
// openGemOrders, paidGemOrders (sets); inviteLog (sorted set).
//
// Instantiated once, in app/bootstrap.js, with the database handler.

import { mixin } from '../../shared/js/mixin.js';
import NameIndex from './logic/nameindex.js';
import AccountLogic from './logic/accountlogic.js';
import CharacterLogic from './logic/characterlogic.js';
import WorldLogic from './logic/worldlogic.js';
import AccessLogic from './logic/accesslogic.js';
import MaintenanceLogic from './logic/maintenancelogic.js';
import AccountStore from './storage/accountstore.js';
import CharacterStore from './storage/characterstore.js';
import WorldStore from './storage/worldstore.js';
import AccessStore from './storage/accessstore.js';
import FunnelStore from './storage/funnelstore.js';
import ShopStore from './storage/shopstore.js';

class DatabaseLogic {
    constructor(db) {
        this.db = db;
        this.usernames = new NameIndex((n) => this.hasUsername(n), () => this.listUsernames());
        this.playerNames = new NameIndex((n) => this.hasPlayerName(n), () => this.listPlayerNames());
    }

    // Resolves once the startup data migrations have finished (rejects if
    // one failed) -- app/bootstrap.js waits for it before accepting
    // connections.
    get migrationReady() {
        return this.db.migrationReady;
    }
}

mixin(
    DatabaseLogic,
    AccountLogic,
    CharacterLogic,
    WorldLogic,
    AccessLogic,
    MaintenanceLogic,
    AccountStore,
    CharacterStore,
    WorldStore,
    AccessStore,
    FunnelStore,
    ShopStore
);

export default DatabaseLogic;
