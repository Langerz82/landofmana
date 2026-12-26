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

// One trade: gold (and ingredients) for something. It happens as a whole or not
// at all -- everything is checked first, the gold is taken before anything is
// given, and is back where it was if the giving falls through.
//
//   trade(player, {
//       price,        gold to pay; 0 for nothing
//       ingredients,  [[item kind, count], ...] used up as well
//       needsRoom,    refuse without a free inventory slot
//       give          hands over the goods; returns false if it could not, having
//                     changed nothing
//   })
//
// Returns whether it happened. The player is told why not (SHOP_NOGOLD,
// SHOP_NOCRAFTITEMS, SHOP_NOSPACE), and about the gold, but not what they got:
// that is the caller's.

import Messages from '../net/message.js';

export function trade(player, { price, ingredients = [], needsRoom = false, give }) {
    const { items } = player;
    const refuse = (why) => {
        player.sendPlayer(new Messages.Notify('SHOP', why));
        return false;
    };

    if (!canAfford(player, price)) return false;
    for (const [kind, count] of ingredients)
        if (!items.inventory.hasItems(kind, count)) return refuse('SHOP_NOCRAFTITEMS');
    if (needsRoom && !items.inventory.hasRoom()) return refuse('SHOP_NOSPACE');

    const paid = price > 0 ? items.addGold(-price) : 0;
    if (paid === null) return false;
    let given = false;
    try {
        given = give() !== false;
    } finally {
        if (!given && paid) items.addGold(-paid);
    }
    if (!given) return false;

    if (paid) items.sendGoldChange(paid);
    for (const [kind, count] of ingredients) items.inventory.removeItemKind(kind, count);
    return true;
}

// Whether the player has that much gold; if not, they are told so.
export function canAfford(player, price) {
    // SECURITY: getEnchantPrice() returns NaN at the enchant cap, and `gold <
    // NaN` is always false: check for it, or it looks affordable.
    if (!Number.isFinite(price) || price < 0) return false;
    if (player.items.gold[0] >= price) return true;
    player.sendPlayer(new Messages.Notify('SHOP', 'SHOP_NOGOLD'));
    return false;
}
