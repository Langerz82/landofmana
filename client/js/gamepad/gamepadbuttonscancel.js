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

// Extracted from gamepad.js/gamepadbuttons.js: the 'b' (cancel/back) button binding.
// Installed once from gamepad.js's constructor via install*(self).
import { game, app } from '../context.js';
import log from '../log.js';

export function installGamepadButtonsCancel(self) {
    // Selector lookups used repeatedly inside the 'b' button handler below - cached once here
    // (installGamepadButtonsCancel runs once, from Gamepad's constructor) as properties on
    // `self` (the Gamepad instance) instead of re-querying the DOM on every button press.
    // jqAchievementWindow/jqAuctionSellWindow/jqBankWindow/jqConfirmWindow/jqDiedWindow/
    // jqDropWindow/jqInventoryWindow/jqLeaderWindow/jqLooksPreview/jqLooksWindow/jqMenuWindow/
    // jqNotifyWindow/jqPlayerPopupWindow/jqQuestWindow/jqSettingsWindow/jqShopWindow/
    // jqSkillWindow/jqSocialWindow/jqStatWindow are already set on `self` by Gamepad's
    // constructor (gamepad.js) before this function runs.
    self.jqDialogModalConfirmButton2 = $('#dialogModalConfirmButton2');
    self.jqDialogModalNotifyButton1 = $('#dialogModalNotifyButton1');
    self.jqRespawn = $('#respawn');
    self.jqAuctionSellCancel = $('#auctionSellCancel');
    self.jqSocialConfirm = $('#socialconfirm');
    self.jqSocialConfirmNo = $('#socialconfirmno');
    self.jqChatbox = $('#chatbox');
    self.jqSkillsCloseButton = $('#skillsCloseButton');
    self.jqStatsCloseButton = $('#statsCloseButton');
    self.jqInventoryCloseButton = $('#inventoryCloseButton');
    self.jqQuestCloseButton = $('#questCloseButton');
    self.jqAchievementCloseButton = $('#achievementCloseButton');
    self.jqSocialClose = $('#socialclose');
    self.jqSettingsClose = $('#settingsclose');
    self.jqLeaderboardClose = $('#leaderboardclose');
    self.jqShopCloseButton = $('#shopCloseButton');
    self.jqDropCancel = $('#dropCancel');
    self.jqStoreDialogCloseButton = $('#storeDialogCloseButton');
    self.jqCraftDialogCloseButton = $('#craftDialogCloseButton');
    self.jqBankDialogCloseButton = $('#bankDialogCloseButton');
    self.jqAppearanceCloseButton = $('#appearanceCloseButton');

    // Button layout matches godot-client/scripts/ui/gamepad.gd:
    // B = target the closest enemy; with a window / dialog open: cancel, close,
    // deselect. L1 + B = shortcut 2, R1 + B = shortcut 6.
    self.pxgamepad.buttonOn('b', function () {
        log.info('buttonOn = b');
        if (self.leftTopPressed) {
            self.pressShortcut(2);
            return;
        }
        if (self.rightTopPressed) {
            self.pressShortcut(6);
            return;
        }

        if (self.isDialogOpen()) {
            if (self.jqConfirmWindow.is(':visible')) {
                self.jqDialogModalConfirmButton2.trigger('click');
                return;
            }
            if (self.jqNotifyWindow.is(':visible')) {
                self.jqDialogModalNotifyButton1.trigger('click');
                return;
            }
            if (self.jqDiedWindow.is(':visible')) {
                self.jqRespawn.trigger('click');
                return;
            }
            if (self.jqAuctionSellWindow.is(':visible')) {
                self.jqAuctionSellCancel.trigger('click');
                return;
            }
            if (self.jqSocialConfirm.is(':visible')) {
                self.jqSocialConfirmNo.trigger('click');
                self.jqSocialConfirm.css('display', 'none');
            } else if (self.jqPlayerPopupWindow.is(':visible')) {
                game.playerPopupMenu.close();
            } else if (self.jqChatbox.is(':visible')) {
                self.jqChatbox.hide();
            } else if (self.jqSkillWindow.is(':visible')) {
                self.jqSkillsCloseButton.trigger('click');
            } else if (self.jqStatWindow.is(':visible')) {
                self.jqStatsCloseButton.trigger('click');
            } else if (self.jqInventoryWindow.is(':visible')) {
                // FIX: was `game.inventoryHandler`, which has neither `selectedItem` nor
                // `deselectItem()` - that selection state lives on `game.inventoryDialog`
                // (see inventorydialog/inventorydialogselection.js). `inv.selectedItem` was
                // always undefined, so this branch never fired and the cancel button always
                // fell through to closing the whole inventory window instead of just
                // deselecting the highlighted item.
                const inv = game.inventoryDialog;
                if (inv.selectedItem >= 0) {
                    inv.deselectItem();
                    return;
                } else {
                    self.jqInventoryCloseButton.trigger('click');
                }
            } else if (self.jqQuestWindow.is(':visible')) {
                self.jqQuestCloseButton.trigger('click');
            } else if (self.jqAchievementWindow.is(':visible')) {
                self.jqAchievementCloseButton.trigger('click');
            } else if (self.jqSocialWindow.is(':visible')) {
                self.jqSocialClose.trigger('click');
            } else if (self.jqSettingsWindow.is(':visible')) {
                self.jqSettingsClose.trigger('click');
            } else if (self.jqLeaderWindow.is(':visible')) {
                self.jqLeaderboardClose.trigger('click');
            } else if (self.jqShopWindow.is(':visible')) {
                self.jqShopCloseButton.trigger('click');
            } else if (self.jqMenuWindow.is(':visible')) {
                app.menu.show(false);
                self.mainButtonsActive = false;
            } else if (self.jqDropWindow.is(':visible')) {
                self.jqDropCancel.trigger('click');
                return;
            } else if (
                game.storeDialog.visible ||
                game.auctionDialog.visible ||
                game.appearanceDialog.visible
            ) {
                self.jqStoreDialogCloseButton.trigger('click');
            } else if (game.craftDialog.visible) {
                self.jqCraftDialogCloseButton.trigger('click');
            } else if (self.jqBankWindow.is(':visible')) {
                if (game.bankDialog.bankFrame.selectedItem >= 0)
                    game.bankDialog.bankFrame.deselectItem();
                else self.jqBankDialogCloseButton.trigger('click');
            } else if (self.jqLooksWindow.is(':visible')) {
                self.jqAppearanceCloseButton.trigger('click');
            } else if (self.jqLooksPreview.is(':visible')) {
                self.jqAppearanceCloseButton.trigger('click');
            } else if (self.mainButtonsActive) {
                self.mainButtonsActive = false;
                self.setSelectedItem(null);
            }
            if (!self.isDialogOpen()) {
                self.joystickIndex = 0;
                self.setSelectedItem(null);
                self.joystickX = -1;
                self.joystickY = -1;
            }
        } else {
            game.playerTargetClosestEntity(1);
        }
    });

    self.pxgamepad.buttonOff('b', function () {
        log.info('buttonOff = b');

        /*if ($("#attackContainer").is(':visible') && self.selectedItem && self.shortcutActive)
            self.selectedItem.trigger("click");
        self.shortcutActive = false;*/
    });
}
