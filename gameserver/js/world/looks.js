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

import Messages from '../message.js';
import AppearanceData from '../data/appearancedata.js';
import Utils from '../utils.js';

class Looks {
    constructor() {
        this.prices = [];
        this.reset();
    }

    reset() {
        console.info('LOOKS INIT');

        const length = AppearanceData.Data.length;
        for (let i = 0; i < length; i++) {
            this.prices.push(500);
        }
        this.prices[0] = 0; // Sword1
        this.prices[50] = 0; // WoodenBow
        this.prices[77] = 0; // Cloth armor
        this.prices[151] = 0; // Cloth armor
    }

    load(data) {
        const self = this;
        //console.info("LOOKS LOAD: "+JSON.stringify(data));

        // FIX: missing return/else -- when `data` was falsy (e.g. first-ever
        // world load with no saved looks data), this called this.reset() and
        // then fell straight through to `data.parseInt()` anyway, throwing
        // on the exact case it was trying to handle.
        if (!data) {
            this.reset();
            return;
        }

        // FIX: parseInt() was an Array.prototype monkey-patch; migrated to
        // Utils.ArrayParseInt() (see utils.js).
        this.prices = Utils.ArrayParseInt(data);
    }

    // NOTE: `data` was a bare (undeclared) assignment in the original CommonJS
    // source, which created an implicit global there; declared with `var` here
    // since ES modules are always strict mode and forbid implicit globals.
    save(world) {
        console.info('LOOKS SAVED');

        if (!this.prices) return true;

        // The prices as a JSON array of numbers.
        const data = this.prices.slice();
        if (world.userHandler) {
            world.userHandler.sendLooksData(data);
            return true;
        }
        return false;
    }

    modPrice(index, modPrice) {
        this.prices[index] += modPrice;
    }

    pricesToString() {
        return this.prices.join(',');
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
