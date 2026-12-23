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

// Extracted from gamepad.js/gamepadbuttons.js: the 'a' (accept/confirm) button binding.
// Installed once from gamepad.js's constructor via install*(self).
import { getGamePadShortcut, setGamePadShortcut } from './gamepad.js';
import { game } from '../context.js';
import uiState from '../uistate.js';
import log from '../log.js';

export function installGamepadButtonsAction(self) {
    // Selector lookups used repeatedly inside the 'a' button handler below - cached once here
    // (installGamepadButtonsAction runs once, from Gamepad's constructor) as properties on
    // `self` (the Gamepad instance) instead of re-querying the DOM on every button press.
    // jqAuctionSellWindow/jqBankWindow/jqConfirmWindow/jqDiedWindow/jqDropWindow/
    // jqInventoryWindow/jqLooksPreview/jqMenuWindow/jqNotifyWindow/jqPlayerPopupWindow/
    // jqSettingsWindow/jqSkillWindow/jqStatWindow are already set on `self` by Gamepad's
    // constructor (gamepad.js) before this function runs.
    self.jqDialogModalConfirmButton1 = $('#dialogModalConfirmButton1');
    self.jqDialogModalNotifyButton1 = $('#dialogModalNotifyButton1');
    self.jqAuctionSellAccept = $('#auctionSellAccept');
    self.jqRespawn = $('#respawn');
    self.jqSocialConfirm = $('#socialconfirm');
    self.jqSocialConfirmYes = $('#socialconfirmyes');
    self.jqDropAccept = $('#dropAccept');
    self.jqChangeLookUnlock = $('#changeLookUnlock');
    // self.jqChangeLookNext/self.jqCharacterMenu already set on `self` by Gamepad's
    // constructor (gamepad.js).

    // Button layout matches godot-client/scripts/ui/gamepad.gd:
    // A = interact next to the player / press the selected item in a window,
    // L1 + A = shortcut 1, R1 + A = shortcut 5.
    self.pxgamepad.buttonOn('a', function () {
        log.info('buttonOn = a');
        if (self.leftTopPressed) {
            self.pressShortcut(1);
            return;
        }
        if (self.rightTopPressed) {
            self.pressShortcut(5);
            return;
        }

        if (self.isDialogOpen()) {
            if (self.jqConfirmWindow.is(':visible')) {
                self.jqDialogModalConfirmButton1.trigger('click');
                return;
            }
            if (self.jqNotifyWindow.is(':visible')) {
                self.jqDialogModalNotifyButton1.trigger('click');
                return;
            }
            if (
                game.storeDialog.visible ||
                game.auctionDialog.visible ||
                (game.appearanceDialog.visible &&
                    !self.jqLooksPreview.is(':visible')) ||
                game.craftDialog.visible
            ) {
                if (self.selectedItem) {
                    self.selectedItem.trigger('click');
                }
            }
            if (self.jqAuctionSellWindow.is(':visible')) {
                self.jqAuctionSellAccept.trigger('click');
                return;
            }
            if (self.jqDiedWindow.is(':visible')) {
                self.jqRespawn.trigger('click');
                return;
            }
            if (self.jqSocialConfirm.is(':visible')) {
                self.jqSocialConfirmYes.trigger('click');
            } else if (self.jqPlayerPopupWindow.is(':visible')) {
                // NOTE: self.playerMode is a runtime-computed selector (not cached - varies
                // by state, no single fixed value to cache).
                $(self.playerMode).trigger('click');
            } else if (self.jqDropWindow.is(':visible')) {
                self.jqDropAccept.trigger('click');
                return;
            }
            if (self.jqLooksPreview.is(':visible')) {
                if (game.appearanceDialog.unlockLookMode)
                    self.jqChangeLookUnlock.trigger('click');
                else self.jqChangeLookNext.trigger('click');
                return;
            } else if (self.jqSkillWindow.is(':visible')) {
                // FIX: was `game.selectedSkill`, which is never assigned anywhere - the real
                // selection state is `game.skillDialog.page.selectedSkill` (set in
                // dialog/skilldialog.js's fnSelectSkill). Also
                // `self.playerShortcut.format(self.shortcutAssign)` called .format() (a
                // String.prototype method, see utils.js) on `playerShortcut`, which is an
                // array of shortcut-slot selectors indexed by position elsewhere in this file
                // family (see gamepadbuttonsface.js/gamepadnavigation.js) - should be indexed
                // the same way here.
                if (game.skillDialog.page.selectedSkill) {
                    $(self.playerShortcut[self.shortcutAssign]).trigger(
                        'click'
                    );
                    self.mainButtonsActive = false;
                    self.joystickX = 0;
                    self.joystickY = 0;
                } else if (self.selectedItem) {
                    self.selectedItem.trigger('click');
                    if (uiState.shortcutData == null) {
                        self.mainButtonsActive = false;
                        if (getGamePadShortcut()) {
                            self.joystickX = getGamePadShortcut().x;
                            self.joystickY = getGamePadShortcut().y;
                            self.setSelectedItem(getGamePadShortcut().item);
                            setGamePadShortcut(null);
                        } else {
                            self.joystickX = 0;
                            self.joystickY = 0;
                        }
                    }
                }
                return;
            } else if (self.jqStatWindow.is(':visible')) {
                if (self.selectedItem) {
                    self.selectedItem.trigger('click');
                }
            } else if (self.jqBankWindow.is(':visible')) {
                if (self.selectedItem) self.selectedItem.trigger('click');
                return;
            } else if (self.jqInventoryWindow.is(':visible')) {
                if (self.selectedItem) {
                    self.selectedItem.trigger('click');
                }
                if (uiState.dragItem == null) {
                    self.mainButtonsActive = false;
                    if (getGamePadShortcut()) {
                        self.joystickX = getGamePadShortcut().x;
                        self.joystickY = getGamePadShortcut().y;
                        self.setSelectedItem(getGamePadShortcut().item);
                        setGamePadShortcut(null);
                    } else {
                        self.joystickX = 0;
                        self.joystickY = 0;
                    }
                }
                return;
            } else if (self.jqMenuWindow.is(':visible')) {
                if (self.selectedItem) self.selectedItem.trigger('click');
            } else if (self.jqSettingsWindow.is(':visible')) {
                if (self.selectedItem) {
                    self.selectedItem.trigger('click');
                }
            } else if (self.mainButtonsActive) {
                log.info('self.mainButtonsActive');
                if (self.selectedItem) {
                    self.selectedItem.trigger('click');

                    /*if (self.selectedItem.attr('id') === 'charactermenu')
              {
                self.setSelectedItem($("#inventorybutton"));
              }*/
                    /*if (self.selectedItem[0].id === 'shortcutbutton')
              {
                self.shortcutActive = true;
              }*/
                    self.dialogOpen(self.jqCharacterMenu);
                }
                self.mainButtonsActive = false;
            }
            self.joystickX = 0;
            self.joystickY = 0;
        } else {
            // (the cursor-mode click is on Y now)
            game.makePlayerInteractNextTo();
        }
    });
}
