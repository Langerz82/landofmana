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

import Button2 from '../ui/button2.js';

const InventoryMode = Types.InventoryMode;

// InventoryDialog's methods are spread over several files; each install* call below adds one file's
// methods to InventoryDialog.prototype.
import { installInventoryDialogSelection } from './inventorydialogselection.js';
import { installInventoryDialogEvents } from './inventorydialogevents.js';
import { installInventoryDialogDisplay } from './inventorydialogdisplay.js';
import { installInventoryDialogCooldown } from './inventorydialogcooldown.js';
import { game } from '../context.js';
import Types from '../../shared/js/gametypes.js';
import Utils from '../utils.js';

export default class InventoryDialog {
    constructor() {
        this.maxInventoryNumber = 30;
        this.inventory = [];

        this.scale = game.renderer.getUiScaleFactor();
        this.xscale = game.renderer.getIconScaleFactor();

        this.inventorybutton = new Button2('#inventorybutton', {
            background: {
                left: 196 * this.scale,
                top: 314 * this.scale,
                width: 17 * this.scale
            },
            kinds: [0, 2],
            visible: false
        });

        this.coolTimeCallback = null;
        this.cooldowns = [];
        this.cooldownTime = 0;

        this.isShowAllInventory = false;

        this.selectedItem = -1;

        const self = this;

        this.jqActionButton = $('#invActionButton');

        this.jqCloseButton = $('#inventoryCloseButton');
        this.jqCloseButton.click(function (event) {
            game.inventoryMode = InventoryMode.MODE_NORMAL;
            self.deselectItem();
            self.hideInventory();
            self.refreshInventory();
            if (self.backPage) {
                self.backPage.show();
                self.backPage = null;
            }
        });

        const jqInventoryGearItems = $('#inventoryGearItems');
        jqInventoryGearItems.click(function (event) {
            self.pageIndex = 0;
            self.deselectItem();
            self.refreshInventoryAll();
        });

        this.jqAllInventoryWindow = $('#allinventorywindow');
        this.jqGemsFrame = $('#allinventorywindow .inventoryGemsFrame');
        this.jqInventoryGold = $('.inventoryGold');
        this.jqInventoryGems = $('.inventoryGems');
        this.jqInventorySellGoldFrame = $('.inventorySellGoldFrame');
        this.jqInventorySellGold = $('.inventorySellGold');

        // Filled in by loadInventoryEvents() (inventorydialogevents.js): the equipment slots belong
        // to EquipmentHandler, which game.js creates after this.
        this.jqEquipmentSlots = null;
        this.jqEquipmentBackgrounds = null;

        this.jqInventoryItemBackgrounds = [];
        this.jqInventoryItems = [];
        this.jqInventoryHighlights = [];
        this.jqSlots = [];

        const itemsPerRow = 5;
        const jqInventoryOffset = $('#inventoryoffset');
        for (let i = 0; i < this.maxInventoryNumber; ++i) {
            const data =
                '<div class="inventoryitembackground" id="inventoryitembackground{0}"><div class="inventoryitem" id="inventoryitem{0}" draggable="true"></div><div class="inventoryhighlight" id="inventoryHL{0}"></div></div>'.format(
                    i
                );
            jqInventoryOffset.append(data);
            const jqInventoryBackground = $('#inventoryitembackground' + i);
            const top = 60 * ~~(i / itemsPerRow);
            const left = 60 * (i % itemsPerRow);
            jqInventoryBackground.css({
                top: top + 'px',
                left: left + 'px'
            });
            this.jqInventoryItemBackgrounds[i] = jqInventoryBackground;
            this.jqInventoryItems[i] = $('#inventoryitem' + i);
            this.jqInventoryHighlights[i] = $('#inventoryHL' + i);
            // Nothing in the page has these ids any more, so each is an empty selection.
            this.jqSlots[i] = $('#slot' + i);
        }
    }

    setCurrency(gold, gems) {
        this.jqInventoryGold.text(Utils.getNumShortHand(gold, 2));
        this.jqInventoryGems.text(gems);
    }

    toggleInventory(open) {
        this.isShowAllInventory = open || !this.isShowAllInventory;
        if (!this.jqAllInventoryWindow.is(':visible')) {
            this.showInventory();
            game.gamepad.dialogOpen(this.jqAllInventoryWindow);
        } else {
            this.hideInventory();
        }
    }

    showInventory() {
        this.pageIndex = 0;
        this.jqInventorySellGoldFrame.hide();
        this.jqGemsFrame.hide();
        if (game.inventoryMode === InventoryMode.MODE_AUCTION) {
            this.jqActionButton.text('LIST');
            this.jqActionButton.show();
        } else if (game.inventoryMode === InventoryMode.MODE_SELL) {
            this.jqActionButton.text('SELL');
            //this.jqActionButton.show();
        } else if (game.inventoryMode === InventoryMode.MODE_ENCHANT) {
            this.jqActionButton.text('ENCHANT');
            //this.jqActionButton.show();
        } else if (game.inventoryMode === InventoryMode.MODE_REPAIR) {
            this.jqActionButton.text('REPAIR');
            //this.jqActionButton.show();
        } else if (game.inventoryMode === InventoryMode.MODE_BANK) {
            this.jqActionButton.text('BANK');
            //this.jqActionButton.show();
        } else if (game.inventoryMode === InventoryMode.MODE_NORMAL) {
            this.jqActionButton.text('DROP');
            //this.jqActionButton.show();
            this.jqGemsFrame.show();
        } else {
            this.jqActionButton.hide();
        }
        this.refreshInventoryAll();
        this.jqAllInventoryWindow.css('display', 'block');
    }

    hideInventory() {
        this.jqAllInventoryWindow.css('display', 'none');
        game.inventoryMode = 0;
    }

    getItems(type, cond) {
        const items = [];
        for (let i = 0; i < this.maxInventoryNumber; ++i) {
            const item = this.getItem(type, i);
            if (item && (!cond || (cond && cond(item)))) items.push(item);
        }
        return items;
    }

    getItem(type, slot) {
        if (slot < 0) return null;
        if (type === 0) {
            return game.inventory.rooms[slot];
        } else if (type === 2) return game.equipment.rooms[slot];
        return null;
    }
}

installInventoryDialogSelection(InventoryDialog.prototype);
installInventoryDialogEvents(InventoryDialog.prototype);
installInventoryDialogDisplay(InventoryDialog.prototype);
installInventoryDialogCooldown(InventoryDialog.prototype);
