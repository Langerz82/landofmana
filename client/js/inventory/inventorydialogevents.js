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

// Mixin extracted from inventorydialog.js: wiring up jQuery click/dragstart/dragover/drop
// handlers for equipment and inventory slots: loadInventoryEvents.
// Applied onto InventoryDialog.prototype via install*(...) call in inventorydialog.js; not a standalone class.
import { game } from '../context.js';
import uiState from '../uistate.js';
import Types from '../../shared/js/gametypes.js';

const InventoryMode = Types.InventoryMode;

// Whether `slot` is the one the item was dragged from. By its type too: a bag
// slot and an equipment slot can have the same number.
function isDragSource(slot) {
    const { type, slot: from } = uiState.dragItem;
    return $(slot).data('itemType') === type && $(slot).data('itemSlot') === from;
}

export function installInventoryDialogEvents(proto) {
    proto.loadInventoryEvents = function () {
        const self = this;

        const max = game.equipment.maxNumber;
        // Cache-on-first-use: these can't be cached in InventoryDialog's constructor
        // because `game.equipment` doesn't exist yet at that point (see the
        // jqEquipmentSlots/jqEquipmentBackgrounds comment in inventorydialog.js).
        // loadInventoryEvents() only runs once ($(document).ready, from main.js), so
        // populating the arrays here is equivalent to constructor-time caching.
        self.jqEquipmentSlots = [];
        self.jqEquipmentBackgrounds = [];
        for (let i = 0; i < max; i++) {
            const jqEquipment = $('#equipment' + i);
            const jqEquipBackground = $('#equipBackground' + i);
            self.jqEquipmentSlots[i] = jqEquipment;
            self.jqEquipmentBackgrounds[i] = jqEquipBackground;

            jqEquipment.attr('draggable', true);
            jqEquipment.draggable = true;

            jqEquipment.data('itemType', 2);
            jqEquipment.data('itemSlot', i);

            jqEquipBackground.data('itemType', 2);
            jqEquipBackground.data('itemSlot', i);

            jqEquipment.on('click', function (event) {});

            jqEquipBackground.on('click', function (event) {
                const type = $(this).data('itemType');
                const slot = $(this).data('itemSlot');

                if (self.selectedItem < 0) {
                    self.selectEquipment(event, type, slot);
                } else {
                    const dragItem = uiState.dragItem
                        ? self.getItem(uiState.dragItem.type, uiState.dragItem.slot)
                        : null;
                    const item = self.getItem(type, slot);

                    if (dragItem && item) {
                        if (dragItem === item) {
                            self.activateItem(type, slot, item);
                        } else self.handler.moveItem(type, slot);
                    } else if (dragItem) {
                        self.handler.useItem(uiState.dragItem.type, dragItem);
                    } else if (item) {
                        self.handler.useItem(type, item);
                    }
                    self.deselectItem();
                }
                event.stopPropagation();
            });

            jqEquipment.on('dragstart', function (event) {
                const slot = $(this).data('itemSlot');
                self.selectEquipment(event, 2, slot);
            });

            jqEquipment.on('dragover', function (event) {
                event.preventDefault();
            });
            jqEquipBackground.on('dragover', function (event) {
                event.preventDefault();
            });

            jqEquipBackground.on('drop', function (event) {
                if (uiState.dragItem) {
                    if (isDragSource(this)) return;

                    self.handler.moveItem(2, $(this).data('itemSlot'));
                    self.deselectItem();
                }
            });
        }

        for (let i = 0; i < this.maxInventoryNumber; i++) {
            const jqInventoryItem = self.jqInventoryItems[i];
            const jqInventoryItemBackground = self.jqInventoryItemBackgrounds[i];

            jqInventoryItem.attr('draggable', true);
            jqInventoryItem.draggable = true;

            jqInventoryItem.data('itemType', 0);
            jqInventoryItem.data('itemSlot', i);
            jqInventoryItemBackground.data('itemType', 0);
            jqInventoryItemBackground.data('itemSlot', i);

            jqInventoryItemBackground.on('click', function (event) {
                const type = $(this).data('itemType');
                const slot = $(this).data('itemSlot');

                if (self.selectedItem >= 0) {
                    const dragItem = uiState.dragItem
                        ? self.getItem(uiState.dragItem.type, uiState.dragItem.slot)
                        : null;
                    const item = self.getItem(type, slot);
                    if (dragItem && item) {
                        if (dragItem === item) {
                            self.activateItem(type, slot, item);
                        } else {
                            self.handler.moveItem(type, slot);
                        }
                    } else if (dragItem || item) {
                        self.handler.splitItem(type, slot);
                    }
                    self.deselectItem();
                } else {
                    self.selectInventory(this);
                    if (self.selectedItem >= 0) self.handler.moveItem(0, slot, true);
                }
                event.stopPropagation();
            });

            jqInventoryItem.on('dragstart', function (event) {
                if (self.selectedItem < 0) {
                    self.selectInventory(this);
                    if (self.selectedItem >= 0)
                        self.handler.moveItem(0, $(this).data('itemSlot'), true);
                    event.stopPropagation();
                }
            });

            jqInventoryItemBackground.on('dragover', function (event) {
                event.preventDefault();
            });

            jqInventoryItem.on('dragover', function (event) {
                event.preventDefault();
            });

            jqInventoryItemBackground.on('drop', function (event) {
                if (uiState.dragItem) {
                    if (isDragSource(this)) return;

                    self.handler.splitItem(0, $(this).data('itemSlot'));
                    self.deselectItem();
                }
            });
        }

        const jqGame = $('#game');
        jqGame.on('dragover', function (event) {
            event.preventDefault();
        });

        jqGame.on('drop', function (event) {
            game.setMouse(event.offsetX, event.offsetY);

            const invCheck = uiState.dragItem && uiState.dragItem.slot >= 0;

            if (invCheck) {
                self.handler.dropItem(uiState.dragItem.type, uiState.dragItem.slot);
                uiState.dragItem = null;
                self.deselectItem();
            }
        });

        // NOTE: was previously re-fetched into this.sellButton, duplicating the
        // already-cached this.jqActionButton ($('#invActionButton')) from the
        // InventoryDialog constructor; reuse the cached reference instead.
        this.jqActionButton.off().on('click', function (event) {
            const type = parseInt($(this).data('itemType'));
            const slot = parseInt($(this).data('itemSlot'));

            const item = self.getItem(type, slot);

            self.activateItem(type, slot, item, true);
            self.deselectItem();
        });

        const jqInventoryGoldFrame = $('.inventoryGoldFrame');
        jqInventoryGoldFrame.off().on('click', function (event) {
            if (game.inventoryMode === InventoryMode.MODE_BANK) {
                game.bankHandler.askDeposit();
            }
        });
    };
}
