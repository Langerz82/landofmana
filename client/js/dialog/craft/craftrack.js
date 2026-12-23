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

import ShopRack from '../shop/shoprack.js';
import Items from '../../data/items.js';
import { game } from '../../context.js';
import ItemTypes from '../../../shared/js/itemtypes.js';
import Utils from '../../utils.js';

// item.craft is a recipe from shared/data/craft.json: { id, i: [[kind, count], ...] }
export default class CraftRack extends ShopRack {
    buttonText() {
        return 'Craft';
    }

    // The item, "<<", and what it takes.
    fill(item) {
        this.fillNewItem(item);
        const jqNeeds = $('<div class="craftReqs"></div>');
        this.jqExtra.html('<span class="craftBecomes">&lt;&lt;&nbsp;</span>').append(jqNeeds);
        for (const [itemKind, itemNumber] of item.craft.i) {
            const jqIcon = $('<div></div>');
            jqNeeds.append($('<div class="craftitem"></div>').append(jqIcon));
            Items.jqShowItem(jqIcon, { itemKind, itemNumber }, jqIcon);
        }
        this.jqPrice.text(Utils.getNumShortHand(item.craftPrice));
    }

    press(item) {
        const missing = item.craft.i.filter(([kind, count]) => !game.inventory.hasItems(kind, count));
        for (const [kind, count] of missing) {
            game.showNotification(['CHAT', 'SHOP_MISSINGITEMS', count, ItemTypes.getData(kind).name]);
        }
        if (missing.length > 0) {
            game.showNotification(['SHOP', 'SHOP_NOCRAFTITEMS']);
            return;
        }
        if (this.hasGold(item.craftPrice)) game.client.sendStoreCraft(Number(item.craft.id), 1);
    }
}
