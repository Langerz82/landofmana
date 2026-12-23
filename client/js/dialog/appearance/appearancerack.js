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

export default class AppearanceRack extends ShopRack {
    buttonText() {
        return 'UNLOCK';
    }

    fill(item) {
        Items.jqShowItem(this.jqBasket, item, this.jqBasket);
        this.jqBasket.text('');
        this.jqExtra.text(item.name);
        this.jqPrice.text(item.buyPrice);
        this.jqBasketBackground.off().on('click', () => {
            if (game.appearanceDialog.visible) this.press(item);
        });
    }

    // Shows it on the player first; the UNLOCK there buys it.
    press(item) {
        game.appearanceDialog.preview(item);
    }
}
