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

// The item table, from shared/data/items2.json and craft.json. Each side loads the
// files its own way (gameserver/js/data/itemdata.js, client/js/data/items.js) and
// passes them here.
import ItemTypes from '../itemtypes.js';

// Gives each recipe in `crafts` its id, makes the table of items by kind, and sets
// it as ItemTypes' own. Returns it.
export function buildItemKinds(items, crafts) {
    crafts.forEach((craft, id) => (craft.id = id));

    const kinds = { 0: null };
    for (const value of items) {
        kinds[value.id] = {
            name: value.name,
            type: value.type || 'object',
            damageType: value.damageType || 'none',
            typemod: value.typemod || 'none',
            modifier: value.modifier || 0,
            hand: value.hand || 0,
            sprite: value.sprite || '',
            spriteName: value.spriteName || '',
            offset: value.offset || [0, 0],
            buy: value.buy || 0,
            buyCount: value.buyCount || 1,
            staticsheet: value.staticsheet > 0 ? value.staticsheet : 0,
            level: value.level ?? value.modifier,
            legacy: value.legacy || 0,
            cooldown: value.cooldown ?? 10,
            // the recipes that make it
            craft: crafts.filter((craft) => craft.o === value.id)
        };
    }
    ItemTypes.setKindData(kinds);
    return kinds;
}
