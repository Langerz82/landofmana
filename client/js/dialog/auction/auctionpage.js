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

import ShopPage from '../shop/shoppage.js';
import AuctionRack from './auctionrack.js';
import { game } from '../../context.js';
import ItemTypes from '../../../shared/js/itemtypes.js';

// The same thing for sale, but for its price.
const isSameItem = (a, b) =>
    a.kind === b.kind &&
    a.itemCount === b.itemCount &&
    a.item.itemDurabilityMax === b.item.itemDurabilityMax &&
    a.item.itemExperience === b.item.itemExperience;

export default class AuctionPage extends ShopPage {
    // type: 0 the player's own, 1 armor, 2 weapons (as CW_AUCTIONOPEN has it).
    constructor(frame, type) {
        super(frame, type, AuctionRack);
        this.type = type;
    }

    get isOwn() {
        return this.type === 0;
    }

    // Empty until the server answers (AuctionDialog.setListings).
    load() {
        this.items = [];
        game.client.sendAuctionOpen(this.type);
    }

    // listings: [{ index, player, buy, item: ItemRoom }]
    setListings(listings) {
        const items = listings.map(({ index, player, buy, item }) => ({
            index,
            player,
            buyPrice: buy,
            item,
            kind: item.itemKind,
            itemCount: item.itemNumber,
            rank: ItemTypes.KindData[item.itemKind].modifier
        }));
        items.sort(
            (a, b) =>
                a.rank - b.rank ||
                a.kind - b.kind ||
                a.itemCount - b.itemCount ||
                a.buyPrice - b.buyPrice
        );
        // Of the same thing, only the cheapest.
        this.items = this.isOwn ? items : items.filter((item, i) => i === 0 || !isSameItem(item, items[i - 1]));
        this.setPageIndex(0);
    }
}
