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

// The tabs of a shop window, and the navigator for a tab with more than one
// page. The tabs share one set of rows, so only the open one may fill them.
import PageNavigator from '../../ui/pageNavigator.js';
import TabBook from '../../ui/tabbook.js';

export default class ShopFrame extends TabBook {
    constructor(dialog, id, navigator) {
        super(id, dialog);
        this.pageNavigator = new PageNavigator(dialog, navigator);
        this.pageNavigator.onChange((navigator) => {
            const page = this.getActivePage();
            const index = navigator.getIndex() - 1;
            if (dialog.visible && page && page.getPageIndex() !== index) page.setPageIndex(index);
        });
    }

    // Opens a tab, at its first page.
    setPageIndex(index) {
        if (!this.parent.visible) return;
        super.setPageIndex(index);
        const page = this.getActivePage();
        page.load();
        page.setPageIndex(0);
    }

    updateNavigator() {
        const page = this.getActivePage();
        const count = page.getPageCount();
        this.pageNavigator.setCount(count);
        this.pageNavigator.setIndex(page.getPageIndex() + 1);
        this.pageNavigator.setVisible(count > 1);
    }

    close() {
        const page = this.getActivePage();
        if (page) page.close();
    }
}
