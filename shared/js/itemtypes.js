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

/* global bootKind, _, exports, module */

import Types from './gametypes.js';

const ItemTypes = {};
let ItemData = {};
let KindData = {};

ItemTypes.setKindData = (kindData) => {
    KindData = kindData;
    ItemTypes.KindData = kindData;
};

ItemTypes.getData = (k) => {
    const data = KindData[k];
    if (!data || data.legacy == 1) return null;
    return data;
};

// What a weapon or armor is worth in a fight. Unlike getData() also for a legacy
// one, which players may still wear; 0 for a kind that no longer exists.
ItemTypes.getModifier = (kind) => {
    const item = KindData[kind];
    return (item && item.modifier) || 0;
};

ItemTypes.getName = (kind) => {
    try {
        const item = KindData[kind];
        if (!item) return '';
        return item.name;
    } catch (e) {
        console.error(`No name found for item: ${KindData[kind]}`);
        console.error(`Error stack: ${e.stack}`);
    }
};

ItemTypes.getWeaponLevel = (kind) => {
    try {
        const item = KindData[kind];
        if (!item) return 0;
        // The level needed to equip it: its own `level` when items2.json
        // gives one (so a starter weapon can be wielded before its attack
        // bonus would allow), otherwise `modifier`, as before.
        return item.level !== undefined ? item.level : item.modifier;
    } catch (e) {
        console.error(`No level found for weapon: ${KindData[kind]}`);
        console.error(`Error stack: ${e.stack}`);
    }
};

ItemTypes.getLevelByKind = (kind) => {
    const item = KindData[kind];
    if (ItemTypes.isArmor(kind)) {
        return item.level;
    }
    if (ItemTypes.isWeapon(kind)) {
        return item.level;
    }
    return null;
};

ItemTypes.getType = (kind) => {
    try {
        const item = KindData[kind];
        return item.type;
    } catch (e) {
        console.error(`No type found for item: ${kind}`);
        console.error(`Error stack: ${e.stack}`);
    }
};

ItemTypes.getBuyPrice = (kind) => {
    const item = KindData[kind];
    if (!item) return 0;

    const type = item.type;
    if (type == 'bow') {
        return Math.floor(item.modifier * item.modifier * 5);
    } else if (type == 'chest') {
        return Math.floor(item.modifier * item.modifier * 5);
    } else if (ItemTypes.isArmor(kind)) {
        return Math.floor(item.modifier * item.modifier * 10);
    } else if (ItemTypes.isWeapon(kind)) {
        return Math.floor(item.modifier * item.modifier * 5);
    } else if (type == 'object' && item.buy > 0) {
        if (item.buyCount > 1) return item.buy * item.buyCount;
        else return item.buy;
    }
    return 0;
};

ItemTypes.getCraftPrice = (k) => {
    const item = KindData[k];
    if (!item || item.legacy == 1) return 0;

    if (item.buy > 0) return item.buy;

    return ~~(ItemTypes.getBuyPrice(k) / 4);
};

const Clamp = (min, max, value) => {
    if (value < min) return min;
    if (value > max) return max;
    return value;
};

// Items can't be enchanted to this level or higher.
const ENCHANT_MAX = 25;

// The highest level an item can reach by being used.
const ITEM_LEVELS = 30;

const expForItemLevel = (level) => Math.floor(level * 150 * Math.pow(2, level / 10));

// BALANCE: what an item's level is worth follows from the experience it takes, as
// each level makes an item better by the same amount (entity/player/playercombat.js),
// and from the item's own tier, as the gold a monster drops grows with its level.
// Buying a level costs about the gold earned while the item gains it by being used:
// 1 gold per experience for every point of a weapon's modifier. Armor is measured
// by its buy price, so that a helmet's levels cost less than a chest's, and at half
// of that: it gains experience about twice as fast as a weapon (onKillEntity() in
// gameserver/js/entity/player/playercombat.js).
const ARMOR_EXP_PART = 1 / 2;

const goldPerExp = (kind) => {
    if (!ItemTypes.isEquipment(kind)) return 0;
    const gold = Math.sqrt(ItemTypes.getBuyPrice(kind) / 5);
    return ItemTypes.isArmor(kind) ? gold * ARMOR_EXP_PART : gold;
};

// The parts of an item's value the shop pays for it, and a player is advised to ask
// for it at the auction.
const SELL_PART = 1 / 4;
const AUCTION_PART = 1 / 2;

// The part of its buy price, and of the value of its levels, that repairing all of
// its durability costs. Together less than SELL_PART: what a repair costs comes off
// the price of worn gear.
const REPAIR_ITEM_PART = 1 / 40;
const REPAIR_LEVELS_PART = 1 / 80;

// The experience an item's price counts: at least what its level takes. An item at
// the last level goes on earning experience, but none that counts.
const pricedExp = (item) => {
    const level = Clamp(1, ITEM_LEVELS, item.itemNumber);
    return Clamp(
        ItemTypes.itemExpForLevel[level - 1],
        ItemTypes.itemExpForLevel[ITEM_LEVELS - 1],
        item.itemExperience || 0
    );
};

// What an item's levels are worth.
const levelsValue = (item) => pricedExp(item) * goldPerExp(item.itemKind);

// Each repair lowers the maximum durability for good, and every price with it.
const lifeLeft = (item) => item.itemDurabilityMax / 900;

// What an item would cost new: its buy price and that of its levels.
const itemValue = (item) =>
    (ItemTypes.getBuyPrice(item.itemKind) + levelsValue(item)) * lifeLeft(item);

// The part of its durability an item has lost, 0 to 1.
const wornPart = (item) =>
    item.itemDurabilityMax > 0
        ? Clamp(0, 1, 1 - item.itemDurability / item.itemDurabilityMax)
        : 0;

const repairCost = (item) =>
    (ItemTypes.getBuyPrice(item.itemKind) * REPAIR_ITEM_PART +
        levelsValue(item) * REPAIR_LEVELS_PART) *
    lifeLeft(item) *
    wornPart(item);

// What the shop pays.
ItemTypes.getEnchantSellPrice = (item) =>
    Math.floor(itemValue(item) * SELL_PART - repairCost(item));

// What the clients suggest as the price of an auction listing.
ItemTypes.getAuctionPrice = (item) => Math.floor(itemValue(item) * AUCTION_PART);

// The price of the experience missing to the next level. NaN if it can't be
// enchanted, or for an item kind that no longer exists.
ItemTypes.getEnchantPrice = (item) => {
    if (!item || !KindData[item.itemKind]) return NaN;
    if (item.itemNumber + 1 >= ENCHANT_MAX) return NaN;
    const missing = ItemTypes.itemExpForLevel[item.itemNumber] - pricedExp(item);
    return Math.max(1, Math.floor(missing * goldPerExp(item.itemKind)));
};

// What a repair takes off an item's maximum durability, for good.
ItemTypes.REPAIR_WEAR = 50;

// Whether an item can take another repair, or is too worn out.
ItemTypes.canRepair = (item) => item.itemDurabilityMax > ItemTypes.REPAIR_WEAR;

ItemTypes.getRepairPrice = (item) => {
    if (item.itemDurability == item.itemDurabilityMax) return 0;
    return 1 + Math.floor(repairCost(item));
};

ItemTypes.isEquippable = (kind) =>
    ItemTypes.isArmor(kind) ||
    ItemTypes.isWeapon(kind) ||
    ItemTypes.isArcherWeapon(kind) ||
    ItemTypes.isClothes(kind);

ItemTypes.isClothes = (kind) => {
    const item = KindData[kind];
    if (!item) return false;
    return (
        item.type === 'helm' ||
        item.type === 'chest' ||
        item.type === 'gloves' ||
        item.type === 'boots'
    );
};

ItemTypes.isArmor = (kind) => {
    const item = KindData[kind];
    if (!item) return false;
    return ItemTypes.isClothes(kind);
};

ItemTypes.isWeapon = (kind) => {
    const item = KindData[kind];
    if (!item) return false;
    return ItemTypes.isMeleeWeapon(kind) || ItemTypes.isArcherWeapon(kind);
};

ItemTypes.isEquipment = (kind) => {
    const item = KindData[kind];
    if (!item) return false;
    return ItemTypes.isWeapon(kind) || ItemTypes.isArmor(kind);
};

ItemTypes.getSpriteCode = (kind) => {
    const data = KindData[kind];
    if (ItemTypes.isArmor(kind)) {
        return kind;
    }
    if (ItemTypes.isWeapon(kind)) {
        const type = data.type;
        if (!type) return 0;
        if (type == 'sword') return 1;
        if (type == 'axe') return 2;
        if (type == 'hammer') return 12;
        if (type == 'bow') return 50;
    }
    return 0;
};

ItemTypes.getEquipmentSlot = (kind) => {
    if (ItemTypes.isWeapon(kind)) return 4;

    const item = KindData[kind];
    if (!item) return -1;

    if (item.type === 'helm') return 0;
    if (item.type === 'chest') return 1;
    if (item.type === 'gloves') return 2;
    if (item.type === 'boots') return 3;
    return -1;
};

ItemTypes.isMeleeWeapon = (kind) => {
    const item = KindData[kind];
    if (!item) return false;
    return (
        item.type === 'sword' || item.type === 'hammer' || item.type === 'axe'
    );
};

ItemTypes.isHarvestWeapon = (kind) => {
    const item = KindData[kind];
    if (!item) return false;
    return item.type === 'hammer' || item.type === 'axe';
};

ItemTypes.isArcherWeapon = (kind) => {
    const item = KindData[kind];
    if (!item) return false;
    return item.type === 'bow';
};

ItemTypes.isObject = (kind) => {
    const item = KindData[kind];
    if (!item) return false;
    return item.type === 'object';
};

ItemTypes.isCraftItem = (kind) => {
    const item = KindData[kind];
    if (!item) return false;
    return item.type === 'craft';
};

ItemTypes.isLootItem = (kind) => kind >= 1000 && kind < 2000;

ItemTypes.isConsumableItem = (kind) => {
    const item = KindData[kind];
    if (!item) return false;
    return item.type === 'object';
};

ItemTypes.isHealingItem = (kind) => {
    const item = KindData[kind];
    if (!item) return false;
    return (
        item.type === 'object' &&
        (item.typemod == 'health' || item.typemod == 'healthpercent')
    );
};

ItemTypes.isStackedItem = (kind) => {
    const item = KindData[kind];
    if (!item) return false;
    return (
        ItemTypes.isCraftItem(kind) ||
        ItemTypes.isLootItem(kind) ||
        ItemTypes.isConsumableItem(kind)
    );
};

// Armor and weapons that take a higher level than there is: not for sale.
ItemTypes.isBeyondMaxLevel = (kind) =>
    ItemTypes.isEquipment(kind) && KindData[kind].level > Types.MAX_LEVEL;

// What the shops and the craft window list. itemType: 1 what can be bought and
// used, 2 armor, 3 weapons, 4 anything but armor and weapons. The levels are for
// armor and weapons.
ItemTypes.getItemListBy = (itemType, minLevel, maxLevel) => {
    const isGear = itemType == 2 || itemType == 3;
    const isListed = (k, item) => {
        if (itemType == 1) return item.type == 'object' && item.buy > 0;
        if (itemType == 4) return !ItemTypes.isEquipment(k);
        if (!(itemType == 2 ? ItemTypes.isArmor(k) : itemType == 3 && ItemTypes.isWeapon(k))) return false;
        return item.modifier >= minLevel && item.modifier <= maxLevel;
    };

    const items = [];
    for (const k in KindData) {
        const item = KindData[k];
        if (!item || item.legacy == 1 || !isListed(k, item) || ItemTypes.isBeyondMaxLevel(k)) continue;
        items.push({
            name: item.name,
            kind: k,
            type: item.type,
            buyCount: item.buyCount,
            buyPrice: isGear ? ItemTypes.getBuyPrice(k) : item.buy,
            craftPrice: ItemTypes.getCraftPrice(k),
            ...(isGear ? { rank: item.level } : {}),
            itemKind: k,
            itemNumber: item.buyCount,
            craft: item.craft
        });
    }

    if (items.length > 0 && items[0].rank > 0) items.sort((a, b) => a.rank - b.rank);

    return items;
};

ItemTypes.Store = {
    isBuy: (id) => {
        const item = KindData[id];
        if (!item) return false;
        return item.buy > 0;
    },
    isBuyMultiple: (id) => {
        const item = KindData[id];
        if (!item) return false;
        return item.buyCount > 0;
    },
    isSell: (id) => {
        const item = KindData[id];
        if (!item) return false;
        return item.buy >= 2;
    },
    getBuyCount: (id) => {
        const item = KindData[id];
        if (!item) return 1;
        return item.buyCount > 1 ? item.buyCount : 1;
    },

    getItems: (type, min, max) => ItemTypes.getItemListBy(type, min, max)
};

ItemTypes.itemExpForLevel = [];
ItemTypes.itemExpForLevel[0] = 0;

for (let i = 1; i < ITEM_LEVELS; i++) {
    ItemTypes.itemExpForLevel[i] = expForItemLevel(i);
}

ItemTypes.getItemLevel = (exp) => {
    if (exp == 0) return 1;
    for (let i = 1; i < ITEM_LEVELS; i++) {
        if (
            exp > ItemTypes.itemExpForLevel[i - 1] &&
            exp <= ItemTypes.itemExpForLevel[i]
        ) {
            return i;
        }
    }
    return ITEM_LEVELS;
};

ItemTypes.KindData = KindData;
ItemTypes.ItemData = ItemData;

export default ItemTypes;
