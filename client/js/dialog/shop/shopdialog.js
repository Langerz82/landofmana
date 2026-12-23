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

// What the store, craft, auction and looks windows share: a title, up to three
// tabs of things for sale (ShopFrame > ShopPage > ShopRack), a page navigator,
// the player's gold or gems, and sometimes a fourth button (SELL).
//
// The store, auction and looks are one element (#storeDialog) and take turns
// with it, so show() sets everything any of them changes.
import { game } from '../../context.js';
import Dialog from '../dialog.js';
import ShopFrame from './shopframe.js';

export default class ShopDialog extends Dialog {
    // id: the window's element. navigator: how its page navigator's ids start.
    // sideButton: the fourth button's text, if there is one (onSideButton()).
    constructor(id, navigator, { title, tabs, sideButton = '', usesGems = false }) {
        super(game, id);
        this.title = title;
        this.tabs = tabs;
        this.sideButton = sideButton;
        this.usesGems = usesGems;

        const store = id + 'Store';
        this.frame = new ShopFrame(this, store, navigator);
        this.jqTitle = $(id + ' .frame-heading div').first();
        this.jqTabs = [0, 1, 2].map((i) => $(store + i + 'Button'));
        this.jqSideButton = $(store + '3Button');
        this.jqGold = $(store + ' div.inventoryGoldFrame');
        this.jqGems = $(store + ' div.inventoryGemsFrame');

        this.addClose();
    }

    show() {
        this.jqTitle.text(this.title);
        this.jqTabs.forEach((jqTab, i) => {
            jqTab.text(this.tabs[i] || '').toggle(i < this.tabs.length);
        });
        this.jqSideButton
            .text(this.sideButton)
            .toggle(this.sideButton !== '')
            .off()
            .on('click', () => this.onSideButton());
        this.jqGold.toggle(!this.usesGems);
        this.jqGems.toggle(this.usesGems);

        super.show();
        this.frame.setPageIndex(0);
    }

    hide() {
        this.frame.close();
        super.hide();
    }

    onSideButton() {}

    // To pick something of the player's own (an InventoryMode). Closing the
    // inventory comes back here.
    openInventory(mode) {
        const inventory = game.inventoryDialog;
        game.inventoryMode = mode;
        inventory.backPage = this;
        this.hide();
        inventory.showInventory();
        game.gamepad.dialogOpen(inventory.jqAllInventoryWindow);
    }
}
