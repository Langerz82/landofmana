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

// One row of a shop window: an item, its price and a button. A subclass says
// what's in it (fill) and what the button does (press).
import Items from '../../data/items.js';
import Item, { ItemRoom } from '../../entity/item.js';
import { game } from '../../context.js';
import ItemTypes from '../../../shared/js/itemtypes.js';

const ROW_HEIGHT = 60; // px

export default class ShopRack {
    constructor(page, id, index) {
        this.page = page;
        this.item = null;
        this.jqBody = $(id);
        this.jqBasketBackground = $(id + 'BasketBackground');
        this.jqBasket = $(id + 'Basket'); // the icon
        this.jqExtra = $(id + 'Extra'); // the text beside it
        this.jqPrice = $(id + 'Price');
        this.jqButton = $(id + 'BuyButton');
        this.jqBody.css({ position: 'absolute', left: '0px', top: index * ROW_HEIGHT + 'px' });
    }

    // The button is bound again each time: other tabs, and other windows, use
    // the same row.
    show(item) {
        this.item = item;
        this.fill(item);
        this.jqButton
            .text(this.buttonText())
            .off()
            .on('click', () => {
                if (game.ready) this.press(item);
            });
        this.jqBody.css('display', 'block');
    }

    hide() {
        this.item = null;
        this.jqButton.off(); // a gamepad can press a hidden one
        this.jqBody.css('display', 'none');
    }

    buttonText() {
        return '';
    }

    fill(item) {}

    press(item) {}

    // ---- For the subclasses

    // The icon of an item that's made or sold new. Returns its description.
    fillNewItem(item) {
        Items.jqShowItem(this.jqBasket, item, this.jqBasket);
        const info = Item.getInfoMsgEx(new ItemRoom(0, item.kind, 1, 900, 900, 0));
        this.jqBasket.attr('title', info);
        if (ItemTypes.isConsumableItem(item.kind)) this.jqBasket.text('');
        return info;
    }

    // Whether the player has that much gold; tells them if not.
    hasGold(price) {
        if (price <= game.player.gold[0]) return true;
        game.showNotification(['SHOP', 'SHOP_NOGOLD']);
        return false;
    }

    // Asks before gold is spent. name: what is bought.
    askBuy(name, price, onYes) {
        if (!this.hasGold(price)) return;
        game.confirmDialog.confirm('Buy ' + name + ' for ' + price + ' gold?', (yes) => {
            if (yes) onYes();
        });
    }
}
