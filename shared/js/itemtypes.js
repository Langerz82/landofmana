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

/* global bootKind, _, exports, module, Types */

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

ItemTypes.getArmorLevel = (kind) => {
    try {
        const item = KindData[kind];
        if (!item) return 0;
        return item.modifier;
    } catch (e) {
        console.error(`No level found for armor: ${KindData[kind]}`);
        console.error(`Error stack: ${e.stack}`);
    }
};

ItemTypes.getItemByLevel = (type, level) => {
    for (const kind in KindData) {
        const item = KindData[kind];
        if (
            (item.type == 'armor' || item.type == 'armorarcher') &&
            item.type == type &&
            level == item.modifier
        ) {
            return item;
        }
        if (
            (item.type == 'weapon' || item.type == 'weaponarcher') &&
            item.type == type &&
            level == item.modifier
        ) {
            return item;
        }
    }
    return null;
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

// The most gold a player can carry: no sale or repair is priced higher.
const PRICE_MAX = 999999999;

ItemTypes.getEnchantSellPrice = (item) => {
    let value = ItemTypes.getBuyPrice(item.itemKind) / 10;
    const enchantLevel = item.itemNumber;
    if (enchantLevel > 1) {
        value += Math.floor(enchantCost(item, enchantLevel + 1) / 10) || 0;
    }
    value *= item.itemDurabilityMax / 900;
    return Math.min(PRICE_MAX, Math.floor(value));
};

// Items can't be enchanted to this level or higher.
const ENCHANT_MAX = 25;

// The highest level an item can reach by being used.
const ITEM_LEVELS = 30;

const expForItemLevel = (level) => Math.floor(level * 150 * Math.pow(2, level / 10));

ItemTypes.getEnchantPrice = (item, current = false) => {
    if (!item) return NaN;

    const data = KindData[item.itemKind];
    // FIX: `data.modifier` a few lines below used to run with no null-check
    // on `data`, unlike every other lookup in this file (getData(),
    // getWeaponLevel(), getArmorLevel(), etc. all guard `!item`/`!data`
    // first). If item.itemKind isn't in KindData (a legacy/removed item
    // still sitting in someone's inventory, or corrupted item data), this
    // threw a TypeError -- reachable from both the client (equipmenthandler.js's
    // enchantItem(), called directly on the "Enchant" button click) and the
    // server (packets/shophandler.js's enchant validation).
    if (!data) return NaN;
    const enchantLevel = current ? item.itemNumber : item.itemNumber + 1;
    if (enchantLevel >= ENCHANT_MAX) return NaN;
    return enchantCost(item, enchantLevel);
};

// The same for any level, enchantable to or not: what an item is sold and
// repaired for follows from it, also at the highest levels. NaN if unknown.
const enchantCost = (item, enchantLevel) => {
    const data = KindData[item.itemKind];
    if (!data) return NaN;

    // An item at the last level goes on earning experience, but none that counts.
    const experience =
        item.itemNumber >= ITEM_LEVELS
            ? expForItemLevel(ITEM_LEVELS - 1)
            : item.itemExperience;

    const baseLevel = data.modifier;
    // PERF: these two console.info calls ran unconditionally on every
    // enchant-price calculation -- both the client's price-preview button
    // click and the server's own re-validation of that price. Neither
    // affects the returned cost; removed as debug residue rather than
    // gated, since there's no G_DEBUG (or equivalent) reliably available in
    // this file's shared gameserver/userserver/client context.
    const cost = Math.floor(
        baseLevel *
            baseLevel *
            10 *
            Math.pow(2, enchantLevel) *
            Math.max(0, 1 - experience / expForItemLevel(enchantLevel))
    );
    return cost;
};

const Clamp = (min, max, value) => {
    if (value < min) return min;
    if (value > max) return max;
    return value;
};

// What a repair takes off an item's maximum durability, for good.
ItemTypes.REPAIR_WEAR = 50;

// Whether an item can take another repair, or is too worn out.
ItemTypes.canRepair = (item) => item.itemDurabilityMax > ItemTypes.REPAIR_WEAR;

ItemTypes.getRepairPrice = (item) => {
    let value = ItemTypes.getBuyPrice(item.itemKind) / 10;
    if (item.itemDurability == item.itemDurabilityMax) return 0;

    if (item.itemNumber > 1) {
        value = enchantCost(item, item.itemNumber) / 10;
    }
    const mp =
        (item.itemDurabilityMax / 900) *
        (1 - item.itemDurability / item.itemDurabilityMax);
    // PERF: this used to be an unconditional console.info(`getRepairPrice -
    // mp: ${mp}`), on the same repair-price-preview path as
    // getEnchantPrice() above (client button click + server-side
    // re-validation). Removed as debug residue for the same reason --
    // doesn't affect the returned value, and no G_DEBUG (or equivalent)
    // reliably available in this shared gameserver/userserver/client file.
    value *= Clamp(0, 1, mp);
    return Math.min(PRICE_MAX, 1 + Math.floor(value));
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

ItemTypes.isItem = (kind) => {
    const item = ItemTypes.KindData[kind];
    if (!item) return false;
    return (
        ItemTypes.isArmor(kind) ||
        ItemTypes.isWeapon(kind) ||
        item.type == 'object' ||
        item.type == 'craft'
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

// FIX: `for (const k in kindData)` -- lowercase `kindData` isn't declared
// anywhere in this file/module (the real data lives in the module-scope
// `KindData`, capital K, set via setKindData() above and used by every
// other function here). This threw a ReferenceError on every call.
ItemTypes.forEachKind = (callback) => {
    for (const k in KindData) {
        callback(KindData[k], k);
    }
};

// FIX: all three of these called `Types.forEachKind(...)` -- `Types` is the
// unrelated object exported by gametypes.js, which has no `forEachKind`
// method at all (that's defined on `ItemTypes`, immediately above). This
// threw "Types.forEachKind is not a function" on every call. Self-reference
// the local `ItemTypes.forEachKind` instead.
ItemTypes.forEachArmorKind = (callback) => {
    ItemTypes.forEachKind((kind, kindName) => {
        if (ItemTypes.isArmor(kind)) {
            callback(kind, kindName);
        }
    });
};

ItemTypes.forEachWeaponKind = (callback) => {
    ItemTypes.forEachKind((kind, kindName) => {
        if (ItemTypes.isWeapon(kind)) {
            callback(kind, kindName);
        }
    });
};

ItemTypes.forEachArcherWeaponKind = (callback) => {
    ItemTypes.forEachKind((kind, kindName) => {
        if (ItemTypes.isArcherWeapon(kind)) {
            callback(kind, kindName);
        }
    });
};

ItemTypes.getItemListBy = (itemType, minLevel, maxLevel) => {
    const ItemsList = [];
    for (const k in KindData) {
        const item = KindData[k];
        if (!item || item.legacy == 1) continue;

        if (itemType == 4 && !(ItemTypes.isArmor(k) || ItemTypes.isWeapon(k))) {
            ItemsList.push({
                name: item.name,
                kind: k,
                type: item.type,
                buyCount: item.buyCount,
                buyPrice: item.buy,
                craftPrice: ItemTypes.getCraftPrice(k),
                itemKind: k,
                itemNumber: item.buyCount,
                craft: item.craft
            });
        }
        if (itemType == 1 && item.type == 'object' && item.buy > 0) {
            ItemsList.push({
                name: item.name,
                kind: k,
                type: item.type,
                buyCount: item.buyCount,
                buyPrice: item.buy,
                craftPrice: ItemTypes.getCraftPrice(k),
                itemKind: k,
                itemNumber: item.buyCount,
                craft: item.craft
            });
        } else if (
            itemType == 2 &&
            ItemTypes.isArmor(k) &&
            item.modifier >= minLevel &&
            item.modifier <= maxLevel
        ) {
            ItemsList.push({
                name: item.name,
                kind: k,
                type: item.type,
                buyCount: item.buyCount,
                buyPrice: ItemTypes.getBuyPrice(k),
                craftPrice: ItemTypes.getCraftPrice(k),
                rank: item.level,
                itemKind: k,
                itemNumber: item.buyCount,
                craft: item.craft
            });
        } else if (
            itemType == 3 &&
            ItemTypes.isWeapon(k) &&
            item.modifier >= minLevel &&
            item.modifier <= maxLevel
        ) {
            ItemsList.push({
                name: item.name,
                kind: k,
                type: item.type,
                buyCount: item.buyCount,
                buyPrice: ItemTypes.getBuyPrice(k),
                craftPrice: ItemTypes.getCraftPrice(k),
                rank: item.level,
                itemKind: k,
                itemNumber: item.buyCount,
                craft: item.craft
            });
        }
    }

    if (ItemsList.length > 0 && ItemsList[0].rank > 0) {
        ItemsList.sort((a, b) => a.rank - b.rank);
    }

    return ItemsList;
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
        // FIX: was `return false` for a missing item -- every sibling
        // predicate in this object (isBuy/isBuyMultiple/isSell) is a
        // boolean check where `false` is the right "no" answer, but this
        // one returns a count, not a boolean. `false` coerces to 0 in
        // arithmetic (e.g. `price * getBuyCount(id)`), silently zeroing out
        // a calculation instead of surfacing the missing-item case. No
        // current caller in gameserver/js or client/js (only reachable from
        // userserver, which this review didn't have visibility into), but
        // returning 1 -- the same fallback already used for a present item
        // with buyCount <= 1 -- keeps the return type consistently numeric.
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
