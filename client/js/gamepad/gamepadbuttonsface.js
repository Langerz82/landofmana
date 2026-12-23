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

// Extracted from gamepad.js/gamepadbuttons.js: select/x/y face-button bindings
// plus the shared pressShortcut() helper they (and 'a'/'b') call.
// Installed once from gamepad.js's constructor via install*(self).
import { game } from '../context.js';
import log from '../log.js';

export function installGamepadButtonsFace(self) {
    // Selector lookups used repeatedly inside the button handlers below - cached once here
    // (installGamepadButtonsFace runs once, from Gamepad's constructor) as properties on
    // `self` (the Gamepad instance) instead of re-querying the DOM on every button press.
    // jqBankWindow/jqInventoryWindow/jqSkillWindow/jqCharacterMenu are already set on `self`
    // by Gamepad's constructor (gamepad.js) before this function runs.
    self.jqInventoryGoldFrame = $('#allinventorywindow .inventoryGoldFrame');
    self.jqBankGoldFrame = $('#bankGoldFrame');
    self.jqInvActionButton = $('#invActionButton');
    self.jqBankDialogStoreButton = $('#bankDialogStoreButton');

    self.pxgamepad.buttonOn('select', function () {
        log.info('buttonOn = select');
        if (self.mainButtonsActive) {
            self.mainButtonsActive = false;
            self.setSelectedItem(null);
            return;
        }

        self.setSelectedItem(self.jqCharacterMenu);
        self.mainButtonsActive = true;
        self.joystickX = 0;
        self.joystickY = 0;
    });

    self.pressShortcut = function (index) {
        self.setSelectedItem($(self.playerShortcut[index]));
        self.selectedItem.trigger('click');
    };

    // Button layout matches godot-client/scripts/ui/gamepad.gd:
    // X = click at the cursor (the game world under the gamepad cursor);
    // L1 + X = shortcut 3.
    // (The old X-in-inventory / skills "pick a shortcut slot" flow is gone:
    // highlight the item / skill and press the shortcut - L1 / R1 + a face
    // button - and shortcut.js assigns it.)
    self.pxgamepad.buttonOn('x', function () {
        if (self.leftTopPressed) {
            self.pressShortcut(3);
            return;
        }
        if (self.rightTopPressed) {
            return;
        }

        log.info('buttonOn = x');
        game.click();
    });

    self.pxgamepad.buttonOff('x', function () {
        log.info('buttonOff = x');
    });

    // Y (hold) = cursor mode while held (the left stick moves the cursor
    // instead of the player); L1 + Y = shortcut 4.
    self.pxgamepad.buttonOn('y', function () {
        if (self.leftTopPressed) {
            self.pressShortcut(4);
            return;
        }
        if (self.rightTopPressed) {
            return;
        }

        log.info('buttonOn = y');
        self.navMouse = true;   // until Y is released
    });

    self.pxgamepad.buttonOff('y', function () {
        log.info('buttonOff = y');
        self.navMouse = false;
    });

    // Start = settings (open / close).
    self.pxgamepad.buttonOn('start', function () {
        if (self.jqSettingsWindow.is(':visible'))
            $('#settingsclose').trigger('click');
        else $('#settingsbutton').trigger('click');
    });
}
