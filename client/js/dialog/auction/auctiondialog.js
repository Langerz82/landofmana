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

// The auction NPC's window: the player's own listings, armor and weapons from
// others, and SELL to list something.
import ShopDialog from '../shop/shopdialog.js';
import AuctionPage from './auctionpage.js';
import Types from '../../../shared/js/gametypes.js';

export default class AuctionDialog extends ShopDialog {
    constructor() {
        super('#storeDialog', 'store', {
            title: 'AUCTION',
            tabs: ['LIST', 'ARMOR', 'WEAPONS'],
            sideButton: 'SELL'
        });
        for (const type of [0, 1, 2]) this.frame.add(new AuctionPage(this.frame, type));
    }

    // The listings of one tab (WC_AUCTIONOPEN). Too late if another tab is open
    // by now, or the window is closed: opening a tab asks for them again.
    setListings(type, listings) {
        const page = this.frame.getActivePage();
        if (this.visible && page === this.frame.pages[type]) page.setListings(listings);
    }

    onSideButton() {
        this.openInventory(Types.InventoryMode.MODE_AUCTION);
    }
}
