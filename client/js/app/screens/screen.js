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

// One of the windows before the game starts. A screen looks after its own
// window, fields and buttons; what they share (the user, the connection) is on
// `app`, and the other screens are app.login, app.register, and so on.
import lang from '../../data/langdata.js';
import { passwordProblem, usernameProblem } from '../forms.js';

export default class Screen {
    constructor(app, selector) {
        this.app = app;
        this.jqWindow = $(selector);
        this.fields = []; // the inputs an error can mark
    }

    isOpen() {
        return this.jqWindow.is(':visible');
    }

    // Shows a lang.json text as an error, marking `field` (or null). Returns
    // false, for the checks below.
    fail(field, key) {
        this.app.showFormError(field, lang.data[key]);
        return false;
    }

    // Whether a username and password ('' = not checked) are allowed.
    checkAccount(nameField, username, passwordField, password) {
        this.app.clearFormErrors();
        const badName = usernameProblem(username);
        if (badName) return this.fail(nameField, badName);
        const badPassword = password !== '' && passwordProblem(password);
        if (badPassword) return this.fail(passwordField, badPassword);
        return true;
    }

    // Enter on a button or link reached with Tab presses that one, not the
    // window's main button.
    static pressesFocused(e) {
        return e.which === 13 && $(e.target).is('button, a');
    }

    // What Enter and Escape do in this window.
    onKeys({ enter, escape }) {
        this.jqWindow.keydown((e) => {
            if (Screen.pressesFocused(e)) return;
            if (e.which === 13 && enter) {
                enter();
                return false;
            }
            if (e.which === 27 && escape) {
                escape();
                return false;
            }
        });
    }

    // Before acting on Enter: puts a phone's keyboard away.
    leaveInputs() {
        $('input').blur();
    }
}
