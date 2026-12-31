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

// Item/equipment selection and activation: selectInventory, activateItem, selectEquipment,
// deselectItem, selectItem. Added to InventoryDialog.prototype by inventorydialog.js.
import { game } from '../context.js';
import uiState from '../uistate.js';
import lang from '../data/langdata.js';
import Types from '../../shared/js/gametypes.js';
import ItemTypes from '../../shared/js/itemtypes.js';

const InventoryMode = Types.InventoryMode;

// The most an auction can ask (itemPriceMax in shared/server/protocol/worlduser.js).
const AUCTION_PRICE_MAX = 99999999;

export function installInventoryDialogSelection(proto) {
    proto.selectInventory = function (jq) {
        if (!game || !game.ready) return;

        const type = $(jq).data('itemType');
        const slot = $(jq).data('itemSlot');

        const item = this.getItem(type, slot);

        this.jqInventorySellGold.html('0');
        if (item) {
            const kind = item.itemKind;
            if (
                game.inventoryMode === InventoryMode.MODE_ENCHANT ||
                game.inventoryMode === InventoryMode.MODE_REPAIR
            ) {
                if (!ItemTypes.isEquipment(kind)) return;
            }
            if (
                game.inventoryMode === InventoryMode.MODE_SELL ||
                game.inventoryMode === InventoryMode.MODE_AUCTION
            ) {
                if (ItemTypes.isLootItem(kind)) return;
            }
        }
        // (a bag slot and an equipment slot can have the same number)
        const selected = this.selectedItem === slot && this.selectedType === type;
        if (item && !selected) {
            this.jqInventorySellGoldFrame.show();
            this.selectItem(this.selectedType, this.selectedItem, false);
            this.selectItem(type, slot, true);
            this.jqActionButton.data('itemType', type);
            this.jqActionButton.data('itemSlot', slot);
            this.jqActionButton.show();

            if (game.inventoryMode === InventoryMode.MODE_AUCTION) {
                const value = ~~(ItemTypes.getEnchantSellPrice(item) / 2);
                this.jqInventorySellGold.html(parseInt(value));
            } else if (game.inventoryMode === InventoryMode.MODE_SELL) {
                this.jqInventorySellGold.html(
                    parseInt(ItemTypes.getEnchantSellPrice(item))
                );
            } else if (game.inventoryMode === InventoryMode.MODE_REPAIR) {
                this.jqInventorySellGold.html(
                    parseInt(ItemTypes.getRepairPrice(item))
                );
            } else if (game.inventoryMode === InventoryMode.MODE_ENCHANT) {
                this.jqInventorySellGold.html(
                    parseInt(ItemTypes.getEnchantPrice(item))
                );
            } else if (game.inventoryMode === InventoryMode.MODE_BANK) {
                this.jqInventorySellGoldFrame.hide();
            } else if (game.inventoryMode === InventoryMode.MODE_NORMAL) {
                this.jqInventorySellGoldFrame.hide();
            }
            return;
        }

        if (item && selected) {
            let triggerClick = false;
            if (
                game.inventoryMode === InventoryMode.MODE_AUCTION ||
                game.inventoryMode === InventoryMode.MODE_SELL ||
                game.inventoryMode === InventoryMode.MODE_REPAIR ||
                game.inventoryMode === InventoryMode.MODE_ENCHANT ||
                game.inventoryMode === InventoryMode.MODE_BANK
            ) {
                triggerClick = true;
            }
            if (triggerClick) {
                this.jqActionButton.data('itemType', type);
                this.jqActionButton.data('itemSlot', slot);
                this.jqActionButton.trigger('click');
            }
            this.deselectItem();
        }
    };

    // Whether the slot still has the item the player was asked about: what they
    // wear can change by itself (the tool for a tree, gameinteractioncombat.js).
    proto.isStillThere = function (type, slot, item) {
        const now = this.getItem(type, slot);
        return !!now && now.itemKind === item.itemKind && now.itemNumber === item.itemNumber;
    };

    // Asks before something the player is wearing goes. question: its text in
    // lang.json, with {0} for the item's name.
    proto.askWorn = function (slot, item, question, args, onYes) {
        const name = ItemTypes.KindData[item.itemKind].name;
        game.confirmDialog.confirm(lang.data[question].format([name, ...args]), (yes) => {
            if (yes && this.isStillThere(2, slot, item)) onYes();
        });
    };

    // Asks before an item in the bag is sold.
    proto.askSell = function (type, slot, item) {
        const name = ItemTypes.KindData[item.itemKind].name;
        const price = ItemTypes.getEnchantSellPrice(item);
        game.confirmDialog.confirm('Sell ' + name + ' for ' + price + ' gold?', (yes) => {
            if (yes && this.isStillThere(type, slot, item)) game.client.sendStoreSell(type, slot);
        });
    };

    proto.activateItem = function (type, slot, item, btnPressed) {
        if (item) {
            const kind = item.itemKind;
            if (game.inventoryMode === InventoryMode.MODE_AUCTION) {
                if (
                    ItemTypes.isLootItem(kind) ||
                    ItemTypes.isConsumableItem(kind)
                )
                    return;

                const value = ~~(ItemTypes.getEnchantSellPrice(item) / 2);
                game.app.priceDialog.ask(
                    (price) => {
                        if (this.isStillThere(type, slot, item))
                            game.client.sendAuctionSell(type, slot, price);
                    },
                    { count: value, max: AUCTION_PRICE_MAX }
                );
            } else if (game.inventoryMode === InventoryMode.MODE_SELL) {
                // (the shop takes neither)
                if (ItemTypes.isLootItem(kind) || ItemTypes.isConsumableItem(kind)) return;

                if (type === 2)
                    this.askWorn(slot, item, 'SHOP_SELL_WORN', [ItemTypes.getEnchantSellPrice(item)], () =>
                        game.client.sendStoreSell(2, slot)
                    );
                else this.askSell(type, slot, item);
            } else if (game.inventoryMode === InventoryMode.MODE_REPAIR) {
                if (!ItemTypes.isEquipment(kind)) return;

                game.equipment.repairItem(type, slot, item);
            } else if (game.inventoryMode === InventoryMode.MODE_ENCHANT) {
                if (!ItemTypes.isEquipment(kind)) return;

                game.equipment.enchantItem(type, slot, item);
            } else if (game.inventoryMode === InventoryMode.MODE_BANK) {
                if (!game.bankHandler.isBankFull()) {
                    this.handler.moveItem(1, -1);
                }
            } else if (game.inventoryMode === InventoryMode.MODE_NORMAL) {
                if (this.selectedItem >= 0 && btnPressed)
                    this.handler.dropItem(type, slot);
                else {
                    if (uiState.dragItem) this.handler.useItem(uiState.dragItem.type, item);
                }
            } else {
                if (uiState.dragItem) this.handler.useItem(uiState.dragItem.type, item);
            }
        } else {
            this.handler.splitItem(1, slot);
        }
    };

    proto.selectEquipment = function (event, type, slot) {
        const item = this.getItem(type, slot);
        if (item !== null && uiState.dragItem && uiState.dragItem.item !== item)
            this.deselectItem();

        if (this.selectedItem < 0) {
            this.selectInventory(event.target);
            if (this.selectedItem >= 0) this.handler.moveItem(2, slot, true);
            event.stopPropagation();
        }
    };

    proto.deselectItem = function () {
        uiState.dragItem = null;
        this.selectItem(this.selectedType, this.selectedItem, false);
        this.jqActionButton.hide();
    };

    proto.selectItem = function (type, slot, select) {
        // slot is -1 when nothing was selected.
        let htmlItem =
            slot >= 0
                ? type === 2
                    ? this.jqEquipmentBackgrounds && this.jqEquipmentBackgrounds[slot]
                    : this.jqInventoryItemBackgrounds[slot]
                : null;
        htmlItem = htmlItem || $();
        this.selectedType = type;
        if (select) {
            this.selectedItem = slot;
            htmlItem.css({
                border: this.scale + 'px solid white'
            });
        } else {
            this.selectedItem = -1;
            htmlItem.css({
                border: 'none'
            });
        }
    };
}
