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

// One class per item kind, made from the data.
import fetchJson from '../lib/fetchjson.js';
import Item from '../entity/item.js';
import ItemLoot from './itemlootdata.js';
import { game } from '../context.js';
import ItemTypes from '../../shared/js/itemtypes.js';

const [CraftData, Staticsheet, itemParse] = await Promise.all([
    fetchJson('shared/data/craft.json'),
    fetchJson('data/staticsheet.json'),
    fetchJson('shared/data/items2.json')
]);

const Items = {};
let id = 0;
for (let craft of CraftData) {
    craft.id = id++;
}

const getCraftData = function (index) {
    const data = [];
    for (let craft of CraftData) {
        if (craft.o === index) data.push(craft);
    }
    return data;
};

const kindData = {};
kindData[0] = null;
//log.info(JSON.stringify(itemParse));
$.each(itemParse, function (itemKey, itemValue) {
    const kind = itemValue.id;
    if (
        itemValue.type === 'weapon' ||
        itemValue.type === 'weaponarcher' ||
        ItemTypes.isArmor(kind) ||
        itemValue.type === 'object' ||
        itemValue.type === 'craft'
    ) {
        Items[itemKey + 1] = class extends Item {
            constructor(id) {
                super(id, parseInt(itemKey), itemValue.type);
            }
        };
    }
    const itemData = {
        name: itemValue.name,
        type: itemValue.type || 'object',
        damageType: itemValue.damageType || 'none',
        typemod: itemValue.typemod || 'none',
        modifier: itemValue.modifier || 0,
        hand: itemValue.hand || 0,
        sprite: itemValue.sprite || '',
        spriteName: itemValue.spriteName || '',
        offset: itemValue.offset || [0, 0],
        buy: itemValue.buy || 0,
        buyCount: itemValue.buyCount || 1,
        staticsheet: itemValue.staticsheet > 0 ? itemValue.staticsheet : 0,
        level: itemValue.level || itemValue.modifier,
        legacy: itemValue.legacy || 0,
        craft: getCraftData(kind)
    };

    if (itemData.type === 'object')
        itemData.cooldown = itemValue.cooldown || 10;

    kindData[kind] = itemData;
});

ItemTypes.setKindData(kindData);

Items.itemLoad = {};

Items.jqShowItem = function (jq, item, jqn, size) {
    size = size || 1;
    const kind = item.itemKind;
    const itemCount = item.itemNumber;
    let itemData = ItemTypes.KindData[kind];
    if (item.sprite) {
        const spriteName = 'item/item-' + item.sprite + '.png';
        itemData = { sprite: spriteName, offset: [0, 0] };
    }
    if (kind >= 1000 && kind < 2000) {
        itemData = ItemLoot[kind - 1000];
    }

    const scale = 2;
    if (itemData.staticsheet && itemData.staticsheet > 0) {
        const data = Staticsheet[itemData.staticsheet];
        if (size > 1) data.scale = size;

        const ow = itemData.offset[0] * data.spritewidth * data.scale;
        const oh = itemData.offset[1] * data.spriteheight * data.scale;

        const margin = (56 - data.spritewidth * data.scale) >> 1;
        jq.css({
            display: 'block',
            'background-image':
                "url('img/" + scale + '/sprites/' + data.sheet + "')",
            'background-size':
                ~~(data.width * data.scale) +
                'px ' +
                ~~(data.height * data.scale) +
                'px',
            'background-position': '-' + ow + 'px -' + oh + 'px',
            margin: margin + 'px',
            'line-height': 51 - (margin << 1) + 'px'
        });
        jq.width(data.spritewidth * data.scale);
        jq.height(data.spriteheight * data.scale);
    } else {
        let spriteName = itemData.sprite;
        if (kind >= 1000 && kind < 2000) {
            spriteName = game.sprites['itemloot'].file;
        } else if (ItemTypes.isEquippable(kind)) {
            spriteName = game.sprites['items'].file;
        }

        const scale = 3;

        const margin = (56 - scale * 16) >> 1;

        const resize = function (img) {
            jq.css({
                'background-size':
                    ~~(img.width * size) + 'px ' + ~~(img.height * size) + 'px',
                'background-position':
                    '-' +
                    itemData.offset[0] * scale * 16 * size +
                    'px -' +
                    itemData.offset[1] * scale * 16 * size +
                    'px'
            });
            jq.width(scale * 16 * size);
            jq.height(scale * 16 * size);
        };

        const filename = 'img/' + scale + '/' + spriteName;

        jq.css({
            display: 'block',
            'background-image': "url('" + filename + "')",
            'background-size': 'auto',
            'background-position':
                '-' +
                itemData.offset[0] * scale * 16 +
                'px -' +
                itemData.offset[1] * scale * 16 +
                'px',
            margin: margin + 'px',
            'line-height': 51 - (margin << 1) + 'px'
        });

        jq.width(scale * 16 * size);
        jq.height(scale * 16 * size);

        if (size > 1) {
            let img = null;
            if (Items.itemLoad[filename]) {
                img = Items.itemLoad[filename];

                const fnResize = function (image) {
                    if (image.complete) {
                        resize(image);
                        return true;
                    }
                    return false;
                };

                const res = fnResize(img);
                // However long the image takes to load.
                if (!res) img.onload = () => resize(img);
            } else {
                img = new Image();
                img.src = filename;
                img.onload = function () {
                    resize(img);
                };
                Items.itemLoad[filename] = img;
            }
        }
    }

    jq.attr('title', Item.getInfoMsgEx(item));
    jq.html(itemCount);

    if (jqn) {
        if (ItemTypes.isEquippable(kind)) {
            jqn.html(ItemTypes.getLevelByKind(kind) + '+' + itemCount);
        } else {
            if (itemCount > 1) jqn.html(itemCount);
        }
    }
};

export default Items;
