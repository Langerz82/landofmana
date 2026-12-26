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
import { inBackground } from '../core/background.js';
import UserMessages from '../net/usermessage.js';

// The current ban list, to every attached gameserver.
export async function sendBansToWorlds() {
    const bans = await DBLogic.loadBans();
    for (const wh of worldHandlers)
        if (wh.world && wh.game_server) wh.sendMessage(new UserMessages.LoadUserBans(bans));
}

export default class WorldData {
    // --- saved by the gameserver (trackWrite(): worldsaving.js)

    // An empty list really means "no listings": the gameserver doesn't save
    // before it has loaded them (its world/auction.js save()).
    handleSavePlayerAuctions(msg) {
        if (!this.hasWorld('handleSavePlayerAuctions')) return;
        this.trackWrite('auctions', DBLogic.saveAuctions(this.world.key, msg));
    }

    // [json] -- every guild on this world (format.js has already checked it
    // is a JSON string within the size limit).
    handleSaveGuilds(msg) {
        if (!this.hasWorld('handleSaveGuilds')) return;
        this.trackWrite('guilds', DBLogic.saveGuilds(this.world.key, msg[0]));
    }

    // [prices] -- an array of numbers (format.js checks it).
    handleSavePlayerLooks(msg) {
        if (!this.hasWorld('handleSavePlayerLooks')) return;
        this.trackWrite('appearance prices', DBLogic.saveLooks(this.world.key, msg[0]));
    }

    // Bans are userserver-wide: these are merged into the shared list, then the
    // updated list goes to EVERY attached gameserver, so a ban issued on one
    // takes effect on all of them straight away.
    async handleSaveUserBans(msg) {
        if (!this.hasWorld('handleSaveUserBans')) return;
        if (Array.isArray(msg[0]) && msg[0].length === 0) return;
        // Not saved: a list without them would lift them on that gameserver, which
        // sends every ban it has again with its next save.
        if (!(await this.trackWrite('bans', DBLogic.saveBans(msg[0])))) return;
        await sendBansToWorlds();
    }

    hasWorld(what) {
        if (!this.world) console.warn(what + ': world is not set.');
        return !!this.world;
    }

    // --- sent to a gameserver that has just connected, each as soon as it is
    // loaded.
    sendWorldData() {
        const key = this.world.key;
        const sendLoaded = (what, loading, message) =>
            inBackground(loading.then((data) => this.sendMessage(message(data))), 'sending ' + what);

        sendLoaded('auctions', DBLogic.loadAuctions(key), (data) => new UserMessages.LoadPlayerAuctions(data));
        // (none saved yet: the gameserver keeps its default prices)
        inBackground(
            DBLogic.loadLooks(key).then((prices) => {
                if (prices) this.sendMessage(new UserMessages.LoadPlayerLooks(prices));
            }),
            'sending appearance prices'
        );
        sendLoaded('bans', DBLogic.loadBans(), (data) => new UserMessages.LoadUserBans(data));
        sendLoaded('guilds', DBLogic.loadGuilds(key), (json) => new UserMessages.LoadGuilds(json));
    }
}
