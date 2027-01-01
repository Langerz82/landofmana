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

// Moving the selection with the pad: a function for each window that can be open. Called by
// gamepad.js's funcNavigation().
import { Navigate, stepOf } from './navigate.js';
import { game } from '../context.js';
import uiState from '../uistate.js';
import Utils from '../utils.js';

// The shop window that's open: its tabs, rows' buttons and page arrows. The store, auction and looks
// windows share theirs, and don't each show every tab; craft has its own.
function shopWindow(self) {
    const craft = game.craftDialog.visible;
    return {
        tabs: (craft ? self.craftDialogSide : self.storeDialogSide).filter((tab) => $(tab).is(':visible')),
        buyButton: craft ? self.craftDialogBuyButton : self.storeDialogBuyButton,
        jqPrev: craft ? self.jqCraftPageNavPrev : self.jqStorePageNavPrev,
        jqNext: craft ? self.jqCraftPageNavNext : self.jqStorePageNavNext
    };
}

function navigateShop(self, navigate) {
    const shop = shopWindow(self);
    const selectTab = (index) => {
        self.joystickX = Utils.clamp(0, shop.tabs.length - 1, index);
        const tab = shop.tabs[self.joystickX];
        // SELL or LOOKS: it opens another window.
        if (tab === self.storeDialogSide[3]) self.joystickX = 0;
        const jqTab = $(tab);
        self.setSelectedItem(jqTab);
        jqTab.trigger('click');
    };
    const selectRow = () => self.setSelectedItem($(shop.buyButton.format(self.joystickY - 1)));

    if (navigate === Navigate.UP) {
        self.joystickY = Utils.clamp(0, 5, self.joystickY - 1);
        if (self.joystickY === 0) selectTab(self.joystickX);
        else selectRow();
    }
    if (navigate === Navigate.DOWN) {
        self.joystickY = Utils.clamp(0, 5, self.joystickY + 1);
        selectRow();
    }
    if (navigate === Navigate.LEFT) {
        if (self.joystickY === 0) selectTab(self.joystickX - 1);
        else shop.jqPrev.trigger('click');
    }
    if (navigate === Navigate.RIGHT) {
        if (self.joystickY === 0) selectTab(self.joystickX + 1);
        else shop.jqNext.trigger('click');
    }
}

function navigateLooksPreview(self, navigate) {
    if (game.appearanceDialog.unlockLookMode) return;
    if (navigate === Navigate.LEFT) self.jqChangeLookPrev.trigger('click');
    if (navigate === Navigate.RIGHT) self.jqChangeLookNext.trigger('click');
}

// One step in a grid of `columns` x `rows`, round to the other side at an edge.
function stepInGrid(self, navigate, columns, rows) {
    const [x, y] = stepOf(navigate);
    self.joystickX = (self.joystickX + x + columns) % columns;
    self.joystickY = (self.joystickY + y + rows) % rows;
}

function selectInView(self, selector) {
    const jqItem = $(selector);
    jqItem.get(0).scrollIntoView();
    self.setSelectedItem(jqItem);
}

function navigateBank(self, navigate) {
    if (navigate === Navigate.NONE) return;
    stepInGrid(self, navigate, 6, 16);
    selectInView(self, self.playerBank.format(self.joystickY * 6 + self.joystickX));
}

// 1 equipment row + 6 inventory rows (5 across x 6 down = 30).
function navigateInventory(self, navigate) {
    if (navigate === Navigate.NONE) return;
    stepInGrid(self, navigate, 5, 7);
    selectInView(
        self,
        self.joystickY === 0
            ? self.playerEquipment[self.joystickX]
            : self.playerInventory.format((self.joystickY - 1) * 5 + self.joystickX)
    );
}

function navigateSkills(self, navigate) {
    if (navigate === Navigate.NONE && uiState.shortcutData) return;
    stepInGrid(self, navigate, 4, 2);
    const jqSkill = $(self.playerDialogSkill.format(self.joystickY * 4 + self.joystickX));
    self.setSelectedItem(jqSkill);
    jqSkill.trigger('click');
}

// The MENU window's buttons showing, in its 3-column grid: left / right step
// one button, up / down one row.
function navigateMenu(self, navigate) {
    const buttons = self.menuButtons.filter((s) => $(s).is(':visible'));
    const len = buttons.length;
    if (len === 0 || navigate === Navigate.NONE) return;
    const COLUMNS = 3;
    const [x, y] = stepOf(navigate);
    const cur = self.selectedItem
        ? buttons.findIndex((s) => self.selectedItem.is(s))
        : -1;
    if (cur >= 0) self.joystickY = cur;
    self.joystickY = (self.joystickY + x + y * COLUMNS + len) % len;
    self.setSelectedItem($(buttons[self.joystickY]));
}

// The MENU and chat buttons, and the shortcut bar beside or below them: row 0 is the MENU
// button, and the chat button comes before the bar's first slot.
function navigateMainButtons(self, navigate) {
    if (navigate === Navigate.NONE) return;

    const style = uiState.shortcutStyle;
    const horizontal = style.indexOf('horizontal') === 0;
    const vertical = style.indexOf('vertical') === 0;
    const reverse = style === 'horizontal-desc' || style === 'vertical-desc' ? -1 : 1;
    const [x, y] = stepOf(navigate);
    // Along the bar; or across it, where there are only two rows, so either way is the other one.
    if (horizontal) {
        self.joystickX = (self.joystickX + x * reverse + 8) % 8;
        self.joystickY = (self.joystickY + Math.abs(y)) % 2;
    } else if (vertical) {
        self.joystickX = (self.joystickX + Math.abs(x)) % 2;
        self.joystickY = (self.joystickY + y * reverse + 8) % 8;
    }

    let button;
    if (self.joystickY === 0) button = self.mainButtons[0];
    else if (self.joystickX === 0) button = self.mainButtons[1];
    else button = self.playerShortcut[(horizontal ? self.joystickX : self.joystickY) - 1];
    self.setSelectedItem($(button));
}

// Up and down a list of buttons, stopping at its ends.
function navigateList(self, navigate, buttons) {
    const y = stepOf(navigate)[1];
    if (y === 0) return;
    self.joystickY = Utils.clamp(0, buttons.length - 1, self.joystickY + y);
    self.setSelectedItem($(buttons[self.joystickY]));
}

function navigateLeaderboard(self, navigate) {
    if (navigate === Navigate.LEFT) self.setSelectedItem($(self.leaderboardselect[0]));
    if (navigate === Navigate.RIGHT) self.setSelectedItem($(self.leaderboardselect[1]));
}

// `self` is the Gamepad. This runs on every navigation tick, so the windows it looks at were
// found once, by Gamepad's constructor.
export function runGamepadNavigation(self, navigate) {
    const showing = (jqWindow) => jqWindow.is(':visible');
    if (
        game.storeDialog.visible ||
        game.auctionDialog.visible ||
        (game.appearanceDialog.visible && !showing(self.jqLooksPreview)) ||
        game.craftDialog.visible
    )
        navigateShop(self, navigate);
    else if (showing(self.jqLooksPreview)) navigateLooksPreview(self, navigate);
    else if (showing(self.jqBankWindow)) navigateBank(self, navigate);
    else if (showing(self.jqMenuWindow)) navigateMenu(self, navigate);
    else if (self.mainButtonsActive) navigateMainButtons(self, navigate);
    else if (showing(self.jqInventoryWindow)) navigateInventory(self, navigate);
    else if (showing(self.jqSkillWindow)) navigateSkills(self, navigate);
    else if (showing(self.jqStatWindow)) navigateList(self, navigate, self.playerDialogStat);
    else if (showing(self.jqSettingsWindow)) navigateList(self, navigate, self.playerSettings);
    else if (showing(self.jqLeaderWindow)) navigateLeaderboard(self, navigate);
}
