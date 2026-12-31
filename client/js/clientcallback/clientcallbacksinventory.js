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

// Gold, item slots, auctions, store products/appearance shop, harvest results. Added to
// ClientCallbacks.prototype by clientcallbacks.js.
import { ItemRoom } from '../entity/item.js';
import { game } from '../context.js';

export function installClientCallbacksInventory(proto) {
    proto.onGold = function ({ gold, bankGold: bankgold, gems }) {

        game.player.gold[0] = gold;
        game.player.gold[1] = bankgold;
        game.player.gems = gems;

        game.inventoryDialog.setCurrency(gold, gems);
        game.bankHandler.setGold(bankgold);
    };

    proto.onItemSlot = function ({ store: type, count, items: fields }) {
        const items = [];
        let t = 0;
        for (let i = 0; i < count; ++i) {
            if (fields[t + 1] === -1) {
                items.push({ slot: fields[t], itemKind: -1 });
                t += 2;
                continue;
            }
            items.push(new ItemRoom(...fields.slice(t, t + 6)));
            t += 6;
        }
        if (type === 0) {
            game.inventory.setInventory(items);
            game.shortcuts.refresh();
        } else if (type === 1) {
            game.bankHandler.setBank(items);
            if (game.bankDialog.visible) game.bankDialog.bankFrame.refresh();
        }
        if (type === 2) {
            game.equipmentHandler.setEquipment(items);
            // Weapon shortcuts dim / light up with what's equipped.
            game.shortcuts.refresh();
        }
    };

    proto.onAuction = function ({ tab, count, listings }) {

        const itemData = [];
        for (let i = 0; i < count; ++i) {
            const [index, player, buy, ...item] = listings.slice(i * 9, i * 9 + 9);
            itemData.push({ index: Number(index), player, buy: Number(buy), item: new ItemRoom(...item.map(Number)) });
        }

        game.auctionDialog.setListings(tab, itemData);
    };

    proto.onAppearance = function (data) {
        game.appearanceDialog.assign(data);
    };

    proto.onHarvest = function ({ id, action, x, y, duration }) {
        const p = game.getEntityById(id);
        if (!p) return;

        if (action === 1) {
            if (p.fsm !== 'HARVEST') {
                p.lookAtTile(x, y);
                p.harvestOn();
            }
            if (p === game.player) p.harvestDuration = duration;
        }
        if (action === 2) {
            // (our own player's forceStop() ends its harvest itself)
            if (p !== game.player) p.endHarvest();
            p.forceStop();
        }
    };
}
