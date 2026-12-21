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

import { ItemTypes } from '../core/common.js';

class BaseItem {
    constructor(arr) {
        if (Array.isArray(arr)) this.set(arr);
    }

    assign(item) {
        this.set([
            Number(item.itemKind),
            Number(item.itemNumber),
            Number(item.itemDurability),
            Number(item.itemDurabilityMax),
            Number(item.itemExperience)
        ]);
    }

    set(arr) {
        const itemKind = Number(arr[0]);
        this.itemKind = itemKind;
        this.itemNumber = Number(arr[1]);
        const itemDurability = ItemTypes.isEquipment(itemKind) ? 900 : 0;
        this.itemDurability =
            arr[2] === null || arr[2] === undefined
                ? itemDurability
                : Number(arr[2]);
        this.itemDurabilityMax =
            arr[3] === null || arr[3] === undefined
                ? itemDurability
                : Number(arr[3]);
        this.itemExperience = Number(arr[4]) || 0;
    }

    addNumber(number) {
        this.itemNumber += Number(number);
    }

    save() {
        return this.toArray().join(',');
    }

    toArray() {
        const cols = [
            this.itemKind,
            this.itemNumber,
            this.itemDurability,
            this.itemDurabilityMax,
            this.itemExperience
        ];
        return cols;
    }
}

export default BaseItem;
