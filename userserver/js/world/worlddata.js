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

// World-wide data for a WorldHandler (worldhandler.js): auctions, guilds,
// appearance prices and bans, saved from and sent to the gameserver. Mixed
// into WorldHandler.prototype by worldhandler.js.

import { DBLogic, worldHandlers } from '../core/context.js';
import UserMessages from '../net/usermessage.js';

export default class WorldData {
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
        DBLogic.saveAuctions(this.world.key, msg, function (key, data, err) {
            if (err) self.saveFailed = true;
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
        DBLogic.saveGuilds(this.world.key, msg[0], function (key, stored, err) {
            if (err) self.saveFailed = true;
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
        DBLogic.saveLooks(this.world.key, msg[0], function (key, data, err) {
            if (err) self.saveFailed = true;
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
        DBLogic.saveBans(msg[0], function (count, err) {
            if (err) self.saveFailed = true;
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

    sendAuctionsToWorld() {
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

    sendLooksToWorld() {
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

    sendBansToWorld() {
        const self = this;
        if (!this.world) {
            console.warn('sendLooksToWorld - no world set.');
            return;
        }
        DBLogic.loadBans(function (db_data) {
            self.sendMessage(new UserMessages.LoadUserBans(db_data));
        });
    }
}
