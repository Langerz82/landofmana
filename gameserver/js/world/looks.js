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

import Messages from '../net/message.js';
import AppearanceData from '../data/appearancedata.js';
import Utils from '../../shared/server/serverutils.js';

class Looks {
    constructor() {
        this.prices = [];
        this.loaded = false; // the saved prices have arrived (load())
        this.reset();
    }

    reset() {
        console.info('LOOKS INIT');

        this.prices = new Array(AppearanceData.Data.length).fill(500);
        this.prices[0] = 0; // Sword1
        this.prices[50] = 0; // WoodenBow
        this.prices[77] = 0; // Cloth armor
        this.prices[151] = 0; // Cloth armor
    }

    // data: the saved prices, [] when there are none yet.
    load(data) {
        // The link to the userserver came back: the prices here are newer.
        if (this.loaded) return;

        if (!Array.isArray(data)) {
            console.warn('looks - load: no data supplied, skipping.');
            return;
        }

        // A look with no usable saved price (added since the last save) keeps its
        // starting price.
        this.reset();
        Utils.ArrayParseInt(data).forEach((price, i) => {
            if (i < this.prices.length && Number.isFinite(price)) this.prices[i] = price;
        });
        this.loaded = true;
    }

    save(world) {
        // SAFETY: until the userserver has sent the saved prices these are just
        // the starting ones, and saving them would overwrite the real ones.
        if (!this.loaded) {
            console.warn('looks - save: prices not loaded yet, not saving.');
            return true;
        }
        console.debug('looks - save');

        // The prices as a JSON array of numbers.
        const data = this.prices.slice();
        if (world.userServer.isConnected()) {
            world.userServer.sendLooksData(data);
            return true;
        }
        return false;
    }

    modPrice(index, modPrice) {
        this.prices[index] += modPrice;
    }

    // Sends the WC_APPEARANCE packet in response to the client's
    // CW_APPEARANCELIST request (packethandler.js's handleAppearanceList) --
    // see Messages.AppearanceList's own comment (message.js) for the wire
    // format this carries (player.user.looks, bit-packed-then-base64 via
    // Utils.BinArrayToBase64()).
    sendLooks(player) {
        player.sendPlayer(new Messages.AppearanceList(player.user, this));
    }
}

export default Looks;
