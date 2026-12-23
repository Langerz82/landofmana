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

// The game menu, like the Godot client's (hud.gd + menu_window.gd): the Menu
// button (#charactermenu, three lines) opens / closes the MENU window
// (#menucontainer), every option a big labelled button. Pressing one closes
// the menu and does it: mainui.js wires each icon / label to its action
// (Button2), and the Chat one opens the chat box.
export default class GameMenu {
    constructor(app) {
        this.jqWindow = $('#menucontainer');
        this.jqButton = $('#charactermenu');

        this.show(false);
        this.jqButton.click(() => this.show(!this.jqWindow.is(':visible')));
        $('#menuclose').click(() => this.show(false));

        this.jqWindow.on('click', '.menutile', (e) => {
            const jqTile = $(e.currentTarget);
            this.show(false);
            if (jqTile.is('#chatmenutile')) {
                app.chatBox.toggle();
                return;
            }
            // A click on the button's edge (not its icon or label, which have
            // their own handlers): the same action.
            if ($(e.target).closest('.menuicon, .menulabel').length === 0) {
                jqTile.find('.menuicon').trigger('click');
            }
        });
    }

    show(on) {
        this.jqWindow.toggle(on);
        this.jqButton.toggleClass('open', on);
    }
}
