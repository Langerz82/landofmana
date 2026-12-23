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

// The box chat is typed in, its button, and whether the chat log shows. What's
// in the log is chathandler/chathandler.js, and the keys are main/maininput.js.
import { game } from '../../context.js';

export default class ChatBox {
    constructor() {
        this.jqBox = $('#chatbox');
        this.jqInput = $('#chatinput');
        this.jqButton = $('#chatbutton');
        this.jqLog = $('#chatLog');

        this.jqButton.click(() => this.toggle());
    }

    isOpen() {
        return this.jqBox.hasClass('active');
    }

    toggle() {
        this.show(!this.isOpen());
    }

    show(on) {
        if (!game.started) return;
        this.jqBox.toggleClass('active', on);
        if (on) this.jqInput.focus();
        else this.jqInput.blur();
        this.jqButton.toggleClass('active', on);
    }

    showLog(on) {
        if (!game.started) return;
        this.jqLog.css('display', on ? 'flex' : 'none');
    }
}
