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

// One tab of a shop window: its items, five rows at a time. A subclass's load()
// says what they are.
import TabPage from '../../ui/tabpage.js';

const ROWS = 5;

export default class ShopPage extends TabPage {
    // index: which tab. Rack: the class of its rows.
    constructor(frame, index, Rack) {
        super(frame, frame.id + 'Page', frame.id + index + 'Button');
        this.items = [];
        this.pageIndex = 0;
        this.racks = [];
        for (let i = 0; i < ROWS; i++) this.racks.push(new Rack(this, frame.id + i, i));
    }

    // Its tab was opened: sets this.items, or asks the server for them.
    load() {}

    getPageCount() {
        return Math.ceil(this.items.length / ROWS);
    }

    getPageIndex() {
        return this.pageIndex;
    }

    setPageIndex(index) {
        this.pageIndex = index;
        this.reload();
    }

    // Shows the items again, after they or the page changed.
    reload() {
        this.pageIndex = Math.max(0, Math.min(this.pageIndex, this.getPageCount() - 1));
        this.racks.forEach((rack, i) => {
            const item = this.items[this.pageIndex * ROWS + i];
            if (item) rack.show(item);
            else rack.hide();
        });
        this.parent.updateNavigator();
    }

    close() {
        for (const rack of this.racks) rack.hide();
        this.setVisible(false);
    }
}
