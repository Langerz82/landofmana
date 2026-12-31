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

import Dialog from '../dialog.js';
import BankFrame from './bankframe.js';
import { game } from '../../context.js';
import uiState from '../../uistate.js';
import Types from '../../../shared/js/gametypes.js';

const InventoryMode = Types.InventoryMode;

export default class BankDialog extends Dialog {
    constructor(game) {
        super(game, '#bankDialog');
        this.scale = 0;
        this.setScale();

        const self = this;

        this.bankFrame = new BankFrame(this);

        this.jqStoreButton = $('#bankDialogStoreButton');
        this.jqStoreButton.off().on('click', function (event) {
            game.inventoryMode = InventoryMode.MODE_BANK;
            game.inventoryDialog.showInventory();
            game.inventoryDialog.backPage = self;
            self.hide();
        });

        const jqBankGoldFrame = $('#bankGoldFrame');
        jqBankGoldFrame.click(function (event) {
            game.bankHandler.askWithdraw();
        });

        this.jqCloseButton = $('#bankDialogCloseButton');
        this.jqCloseButton.click(function (event) {
            self.hide();
        });
    }

    setScale() {
        this.scale = game.renderer.getUiScaleFactor();
    }

    rescale() {
        this.setScale();
        this.bankFrame.rescale(this.scale);
    }

    show() {
        this.rescale();
        this.bankFrame.refresh();
        super.show();
    }

    // What was picked is let go: it would be moved by the first click the next time.
    hide() {
        uiState.dragBank = null;
        this.bankFrame.deselectItem();
        super.hide();
    }
}
