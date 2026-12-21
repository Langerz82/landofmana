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

// The appearance (look) table, read from shared/data/appearance.json (the
// game clients load the same file). Only the gameserver knows what the looks
// are: the userserver stores each account's owned looks as an opaque base64
// bit string (Utils.BinArrayToBase64), one bit per entry here.

import AppearancesJson from '../../shared/data/appearance.json' with { type: 'json' };

// One entry per look, in the file's order: { name, type, sprite, buy }.
export const Data = [];

// Looks by gear type: { weapon, weaponarcher, armor, armorarcher } -> [{ key, val }].
export const ItemGearTypes = {
    weapon: [],
    weaponarcher: [],
    armor: [],
    armorarcher: []
};

AppearancesJson.forEach(function (value, key) {
    Data.push({
        name: value.name,
        type: value.type,
        sprite: value.sprite,
        buy: value.buy
    });
    if (ItemGearTypes[value.type]) {
        ItemGearTypes[value.type].push({ key: key, val: value });
    }
});

// Looks every account owns from the start.
export const STARTER_LOOKS = [0, 50, 77, 151];

export function getSpriteByID(id) {
    return Data[id].sprite;
}

export default { ItemGearTypes, Data, STARTER_LOOKS, getSpriteByID };
