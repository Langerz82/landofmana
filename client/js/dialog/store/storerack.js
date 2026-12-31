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
import { game } from '../../context.js';
import ItemTypes from '../../../shared/js/itemtypes.js';
import Utils from '../../utils.js';

export default class StoreRack extends ShopRack {
    buttonText() {
        return 'Buy';
    }

    fill(item) {
        const info = this.fillNewItem(item);
        if (ItemTypes.isConsumableItem(item.kind)) {
            this.jqExtra.text((item.buyCount > 0 ? 'x' + item.buyCount : '') + ' ' + info);
        } else {
            this.jqExtra.text(ItemTypes.getName(item.kind));
        }
        this.jqPrice.text(Utils.getNumShortHand(ItemTypes.getBuyPrice(item.kind)));
    }

    press(item) {
        const { itemType } = this.page;
        const name = (item.buyCount > 1 ? item.buyCount + ' x ' : '') + ItemTypes.getName(item.kind);
        this.askBuy(name, item.buyPrice, () => game.client.sendStoreBuy(itemType, Number(item.kind), 1));
    }
}
