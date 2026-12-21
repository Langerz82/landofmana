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

import ItemsJson from '../../shared/data/items2.json' with { type: 'json' };
import CraftData from '../../shared/data/craft.json' with { type: 'json' };
import ItemTypes from '../../shared/js/itemtypes.js';
//import {*} from '../core/common.js';

//import { ItemTypes } from '../core/common.js';

let id = 0;
for (const craft of CraftData) {
    craft.id = id++;
}

const getCraftData = function (index) {
    const data = [];
    for (const craft of CraftData) {
        if (craft.o === index) data.push(craft);
    }
    return data;
};

const KindData = {};

KindData[0] = null;
ItemsJson.forEach(function (itemValue, key) {
    const itemData = {
        name: itemValue.name,
        type: itemValue.type ? itemValue.type : 'object',
        damageType: itemValue.damageType ? itemValue.damageType : 'none',
        typemod: itemValue.typemod ? itemValue.typemod : 'none',
        modifier: itemValue.modifier ? itemValue.modifier : 0,
        hand: itemValue.hand ? itemValue.hand : 0,
        sprite: itemValue.sprite ? itemValue.sprite : '',
        spriteName: itemValue.spriteName ? itemValue.spriteName : '',
        offset: itemValue.offset ? itemValue.offset : [0, 0],
        buy: itemValue.buy ? itemValue.buy : 0,
        buyCount: itemValue.buyCount ? itemValue.buyCount : 1,
        staticsheet: itemValue.staticsheet > 0 ? itemValue.staticsheet : 0,
        level:
            itemValue.level !== undefined ? itemValue.level : itemValue.modifier,
        legacy: itemValue.legacy ? itemValue.legacy : 0,
        cooldown: itemValue.cooldown === undefined ? 10 : itemValue.cooldown,
        craft: getCraftData(itemValue.id)
    };

    if (itemData.type === 'object')
        itemData.cooldown =
            itemValue.cooldown === undefined ? 10 : itemValue.cooldown;

    KindData[itemValue.id] = itemData;
});

ItemTypes.setKindData(KindData);

export const Kinds = KindData;
export { CraftData };
export default { Kinds, CraftData };
