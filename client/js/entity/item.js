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

import Entity from './entity.js';
import ItemTypes from '../../shared/js/itemtypes.js';

export function ItemRoom(
    slot,
    itemKind,
    itemNumber,
    itemDurability,
    itemDurabilityMax,
    itemExperience
) {
    this.slot = slot;
    this.itemKind = itemKind;
    this.itemNumber = itemNumber;
    this.itemDurability = itemDurability;
    this.itemDurabilityMax = itemDurabilityMax;
    this.itemExperience = itemExperience;
}
ItemRoom.prototype.toArray = function () {
    return [
        parseInt(this.slot),
        this.itemKind,
        this.itemNumber,
        this.itemDurability,
        this.itemDurabilityMax,
        this.itemExperience
    ];
};
ItemRoom.prototype.toString = function () {
    return this.toArray().join(',');
};

export default class Item extends Entity {
    constructor(
        id,
        type,
        map,
        kind /*, type , durability, durabilityMax, experience*/
    ) {
        super(id, type, map, kind);

        this.kind = kind;
        this.type = type;
        this.wasDropped = false;
        this.count = 1;
    }

    // Loot bags share one sprite; every other item kind names its sprite
    // (a static item sheet such as "weapons") in items2.json's spriteName.
    getSpriteName() {
        if (ItemTypes.isLootItem(this.kind)) return 'itemloot';
        const data = ItemTypes.KindData[this.kind];
        return data && data.spriteName ? data.spriteName : null;
    }

    getInfoMsgEx(item) {
        let msg = '';
        if (ItemTypes.isEquipment(item.itemKind)) {
            msg =
                ItemTypes.getName(item.itemKind) +
                ': Lv ' +
                ItemTypes.getLevelByKind(item.itemKind) +
                (item.itemNumber ? '+' + item.itemNumber + ' ' : ' ') +
                item.itemDurability / 10 +
                '/' +
                item.itemDurabilityMax / 10;
            return msg;
        }
        return ItemTypes.getName(item.itemKind) || '';
    }
}
// Preserved from the original: the instance method is also copied onto the class itself so it
// can be called as Item.getInfoMsgEx(item) as well as instance.getInfoMsgEx(item).
Item.getInfoMsgEx = Item.prototype.getInfoMsgEx;
