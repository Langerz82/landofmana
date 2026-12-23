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

// Converted from AMD (define) + Class.extend to a native ES6 module/class.
import Item from './entity/item.js';
import Items from './data/items.js';
import ItemTypes from '../shared/js/itemtypes.js';
import Utils from './utils.js';

export default class InventoryStore {
    constructor(parent, index) {
        this.parent = parent;
        this.index = index;
        this.itemKind = null;
        this.itemName = null;
        this.itemNumber = 0;
        this.skillKind = 0;
        this.skillLevel = 0;
        this.experience = 0;
        const name = '#dialogInventory' + Utils.fixed(this.index, 2);
        this.jqBackground = $(name + 'Background');
        this.jqBody = $(name + 'Body');
        this.jqNumber = $(name + 'Number');

        this.rescale();
    }

    rescale() {
        this.scale = this.parent.parent.scale;
        const scale = this.scale;

        this.jqBackground.css({
            position: 'absolute',
            left:
                '' +
                (15 * scale + Math.floor(this.index % 6) * (17 * scale)) +
                'px',
            top:
                '' +
                (27 * scale + Math.floor(this.index / 6) * (23 * scale)) +
                'px',
            width: 16 * scale + 'px',
            height: 16 * scale + 'px',
            'background-image': 'url("img/' + scale + '/storedialogsheet.png")',
            'background-position': -300 * scale + 'px ' + -180 * scale + 'px'
        });
        this.jqBody.css({
            position: 'absolute',
            width: 16 * scale + 'px',
            height: 16 * scale + 'px',
            bottom: '1px',
            'line-height': '16px',
            'text-shadow':
                '-1px 0 black, 0 1px black, 1px 0 black, 0 -1px black',
            color: 'rgba(255,255,0,1.0)',
            'font-size': 6 * scale + 'px',
            'text-align': 'center'
        });
        this.jqNumber.css({
            'margin-top': 16 * scale + 'px',
            color: '#fff',
            'font-size': 6 * scale + 'px',
            'text-align': 'center',
            'text-shadow':
                '-1px 0 black, 0 1px black, 1px 0 black, 0 -1px black'
        });

        if (this.itemKind) {
            this.restore();
        }
    }

    getIndex() {
        return this.index;
    }
    getItemKind() {
        return this.itemKind;
    }
    setItemKind(value) {
        if (value == null) {
            this.itemKind = null;
            this.itemName = '';
        } else {
            this.itemKind = value;
            this.itemName = ItemTypes.KindData[value].name;
        }
    }
    getItemName() {
        return this.itemName;
    }

    getComment() {
        return Item.getInfoMsgEx(this);
    }

    assign(arr) {
        this.setItemKind(arr[0]);
        this.itemNumber = arr[1];
        this.skillKind = arr[2];
        this.skillLevel = arr[3];
        this.itemName = ItemTypes.KindData[arr[0]].name;
        this.spriteName = ItemTypes.KindData[arr[0]].sprite;
        this.itemDurability = arr[4];
        this.itemDurabilityMax = arr[5];
        this.itemDurabilityPercent = Utils.Percent(arr[4] / arr[5]);
        this.experience = arr[6];
        this.restore();
    }
    clear() {
        this.setItemKind(null);
        this.itemNumber = 0;
        this.skillKind = 0;
        this.skillLevel = 0;
        this.release();
    }
    release() {
        this.jqBody.css('background-image', '');
        this.jqBody.html('');
        this.jqBody.attr('title', '');
        this.jqNumber.html('');
    }
    restore() {
        Items.jqShowItem(this.jqBody, this, this.jqNumber);

        if (
            !ItemTypes.isObject(this.itemKind) &&
            !ItemTypes.isCraftItem(this.itemKind)
        ) {
            this.jqBody.html(this.itemDurabilityPercent);
        }
    }
}
