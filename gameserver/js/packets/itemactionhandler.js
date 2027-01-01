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

import Item from '../entity/item.js';
import Messages from '../net/message.js';
import { Types, ItemTypes } from '../core/common.js';
import AppearanceData from '../data/appearancedata.js';
import { PlayerEvent } from '../world/taskhandler.js';
import { G_DEBUG } from '../core/constants.js';
import { isNearServiceNpc } from './servicenpc.js';
import protocol from '../net/protocol.js';

// Items: moving them between slots (eat/equip/move/drop), picking up loot, and
// unlocking and wearing appearances.
class ItemActionHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.player = this.ph.player;
        this.world = this.ph.world;
        this.looks = this.world.looks;
        this.taskHandler = this.world.taskHandler;
    }

    // param 1 - action type.
    // type 0 eat.
    // type 1 move, equip, unequip or store (needs params 5 and 6).
    // type 2 drop.

    // param 2 - slot type.
    // slot 0 inventory.
    // slot 1 bank.
    // slot 2 equipment.

    // param 3 slot index. (0-48).
    // param 4 count of items.

    // param 5 - slot type 2.
    // param 6 - slot index 2 (-1 for any free slot).

    handleItemSlot(msg) {
        // 28
        const action = parseInt(msg[0]);

        // slot type, slot index, slot count.
        const slot = [Number(msg[1]), Number(msg[2]), Number(msg[3])];
        const itemStore = this.player.items.itemStore[slot[0]];
        if (!itemStore || slot[1] < 0 || slot[1] >= itemStore.maxNumber) return;
        if (this.player.isDead) {
            // (a potion sent just before they died)
            if (action === 0 && slot[0] === 0) this.player.items.resendSlot(0, slot[1]);
            return;
        }
        let item = null;
        if (slot[1] >= 0)
            item = this.player.items.getStoredItem(slot[0], slot[1], slot[2]);

        let slot2 = null;
        if (msg.length === 6) {
            slot2 = [Number(msg[4]), Number(msg[5])];
            const itemStore2 = this.player.items.itemStore[slot2[0]];
            if (
                !itemStore2 ||
                (slot2[1] !== -1 &&
                    (slot2[1] < 0 || slot2[1] >= itemStore2.maxNumber))
            )
                return;
            if (slot[0] === slot2[0] && slot[1] === slot2[1]) return;
        }
        // SECURITY: anything touching the bank (slot type 1) needs a Bank NPC
        // nearby -- see servicenpc.js.
        if (
            (slot[0] === 1 || (slot2 && slot2[0] === 1)) &&
            !isNearServiceNpc(this.player, 'Bank')
        )
            return;

        if (action === 0) {
            if (slot[0] !== 0) return;
            if (!item || !ItemTypes.isConsumableItem(item.itemKind)) return;
            // No healing while loading the map (Player.isLoadingMap()).
            if (this.player.isLoadingMap()) {
                this.player.items.resendSlot(0, slot[1]);
                return;
            }
            this.player.items.handleInventoryEat(item, slot[1]);
        } else if (action === 1) {
            if (!slot2) return;
            this.player.items.swapItem(slot, slot2);
        } else if (action === 2) {
            // drop item.
            this.player.items.handleStoreEmpty(slot, item);
        }
    }

    handleLoot(message) {
        if (G_DEBUG) console.info('handleLoot');

        const p = this.player;
        const item = p.map.entities.getEntityById(parseInt(message[0]));
        if (!item) {
            if (G_DEBUG) console.info('no item.');
            return;
        }

        if (!p.isNextTooEntity(item)) {
            console.debug('Player is not close enough to item.');
            return;
        }

        if (G_DEBUG) {
            console.info('item=' + item.toString());
            if (item.enemyDrop) console.info('enemyDrop');
        }

        if (item instanceof Item) {
            if (p.items.inventory.putItem(item.room) >= 0) {
                this.taskHandler.processEvent(
                    p,
                    PlayerEvent(Types.EventType.LOOTITEM, item, 1)
                );
                this.ph.broadcast(item.despawn(), false);
                p.map.entities.removeEntity(item);
                if (item.droppedBy && item.droppedBy !== p) this.world.saveTogether(p, item.droppedBy);
            }
        }
    }

    handleAppearanceUnlock(message) {
        if (!isNearServiceNpc(this.player, 'Looks')) return;
        const appearanceIndex = parseInt(message[0]);
        const priceClient = parseInt(message[1]);

        if (
            appearanceIndex < 0 ||
            appearanceIndex >= AppearanceData.Data.length
        )
            return;

        const itemData = AppearanceData.Data[appearanceIndex];
        if (!itemData) return;

        if (!(itemData.type === 'armorarcher' || itemData.type === 'armor'))
            return;

        if (this.player.user.looks[appearanceIndex] === 1) {
            this.looks.sendLooks(this.player);
            return;
        }
        // Until the saved prices have arrived these are only the starting ones.
        if (!this.looks.loaded) {
            this.ph.sendPlayer(
                new Messages.Notify('CHAT', 'ADMIN_MESSAGE', ['The prices are still loading, try again in a moment.'])
            );
            return;
        }
        const price = this.looks.prices[appearanceIndex];
        if (price !== priceClient) {
            this.ph.sendPlayer(
                new Messages.Notify('SHOP', 'SHOP_MISMATCH', [itemData.name])
            );
            this.looks.sendLooks(this.player);
            return;
        }

        let gemCount = 0;

        if (appearanceIndex >= 0) {
            gemCount = this.player.user.gems;

            if (G_DEBUG) console.info('gemCount=' + gemCount);

            if (gemCount >= price) {
                this.player.user.looks[appearanceIndex] = 1;
                this.player.items.modifyGems(-price);
                // Up to the highest price a save accepts: one price above it
                // stopped the whole price list from being saved.
                this.looks.prices[appearanceIndex] = Math.min(
                    price + 100,
                    protocol.LIMITS.playerLooksTotalCost
                );

                this.ph.sendPlayer(
                    new Messages.Notify('SHOP', 'SHOP_BUY', [itemData.name])
                );
                this.looks.sendLooks(this.player);
            } else {
                this.ph.sendPlayer(new Messages.Notify('SHOP', 'SHOP_NOGEMS'));
            }
        }
    }

    handleLookUpdate(message) {
        const type = parseInt(message[0]),
            id = parseInt(message[1]);

        const p = this.player;
        if (id < 0 || id >= AppearanceData.Data.length) return;
        if (type < 0 || type > 1) return;

        const itemData = AppearanceData.Data[id];
        if (!itemData) return;

        if (!(itemData.type === 'armorarcher' || itemData.type === 'armor'))
            return;

        const appearance = this.player.user.looks[id];
        // Type 1 (weapon) changes nothing: only armor appearances get this far
        // (checked above), and an armor's id is no weapon sprite. The clients
        // only send type 0.
        if (appearance === 1) {
            if (type === 0) {
                p.setSprite(0, id);
            }
        }

        p.broadcastSprites();
    }
}

export default ItemActionHandler;
