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

// A small dialog asking for a number, with ACCEPT and CANCEL (Enter and Escape
// press them: main/maininput.js). There are two: how many or how much to move
// (#dropDialog), and the price to sell at (#auctionSellDialog).
export default class CountDialog {
    // name: how its ids start.
    constructor(name) {
        this.jqDialog = $('#' + name + 'Dialog');
        this.jqCount = $('#' + name + 'Count');
        this.onAccept = null; // what the number is for, until it's answered
        this.max = Infinity;
        this.atBank = false; // it's about the bank: closes with its window

        $('#' + name + 'Accept').click(() => {
            this.accept(parseInt(this.jqCount.val()));
            this.hideSoon();
        });
        $('#' + name + 'Cancel').click(() => this.hideSoon());
    }

    // onAccept(count) gets the number, if it's 1 or more, and no more than
    // `max`. `count` is what the field starts with; without it, what was typed
    // last.
    ask(onAccept, { count, max = Infinity, atBank = false } = {}) {
        this.onAccept = onAccept;
        this.max = max;
        this.atBank = atBank;
        if (count !== undefined) this.jqCount.val(count);
        this.jqDialog.show();
        this.jqCount.focus();
        this.jqCount.select();
    }

    // Once per question: pressing ACCEPT twice doesn't send it twice.
    accept(count) {
        const onAccept = this.onAccept;
        this.onAccept = null;
        if (onAccept && count > 0) onAccept(Math.min(count, this.max));
    }

    hide() {
        this.jqDialog.hide();
    }

    // After the click or key that closes it is over.
    hideSoon() {
        setTimeout(() => this.hide(), 100);
    }
}
