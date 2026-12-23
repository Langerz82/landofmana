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

import ShopPage from '../shop/shoppage.js';
import AppearanceRack from './appearancerack.js';
import AppearanceData from '../../data/appearancedata.js';
import { game } from '../../context.js';

// The armor looks the player doesn't have yet.
export default class AppearancePage extends ShopPage {
    constructor(frame) {
        super(frame, 0, AppearanceRack);
    }

    load() {
        const { player } = game;
        const type = player.isArcher() ? 'armorarcher' : 'armor';
        this.items = [];
        if (!player.appearances) return; // not until the server answers
        AppearanceData.forEach((look, index) => {
            if (look.type !== type || look.buy <= 0 || player.appearances[index] !== 0) return;
            this.items.push({
                index,
                itemKind: index,
                name: look.name,
                sprite: look.sprite,
                buyPrice: look.buy
            });
        });
    }
}
