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

// Split out of packethandler.js -- the item/inventory packets: slot
// manipulation (eat/equip/move/drop), world loot pickup, and cosmetic
// appearance purchases/equips (still an "item" in the sense that
// AppearanceData/looks are catalog-purchased, ownable cosmetics, just not
// stored in player.items). Gold transfers and stat-point allocation used to
// live here too, but neither actually touches an item entity or inventory
// slot -- they moved to playerhandler.js. (Store/craft/auction traffic
// already lived in its own shophandler.js before this split.) Same
// constructor(packetHandler) convention as the other split-out handlers.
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
    // type 1 equip.
    // type 2 move item.
    // type 3 drop item.
    // type 4 store item.

    // param 2 - slot type.
    // slot 0 inventory.
    // slot 1 equipment.
    // slot 2 bank.

    // param 3 slot index. (0-48).
    // param 4 count of items.

    // param 5 - slot type 2.
    // param 6 - slot index 2.
    // param 7 - count of items 2.

    handleItemSlot(msg) {
        // 28
        const action = parseInt(msg[0]);

        if (this.player.isDead) return;

        // slot type, slot index, slot count.
        const slot = [Number(msg[1]), Number(msg[2]), Number(msg[3])];
        const itemStore = this.player.items.itemStore[slot[0]];
        if (!itemStore || slot[1] < 0 || slot[1] >= itemStore.maxNumber) return;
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
        // EXPLOIT FIX: anything touching the bank (slot type 1) needs a Bank
        // NPC nearby -- see servicenpc.js.
        if (
            (slot[0] === 1 || (slot2 && slot2[0] === 1)) &&
            !isNearServiceNpc(this.player, 'Bank')
        )
            return;

        if (action === 0) {
            if (slot[0] !== 0) return;
            if (!item || !ItemTypes.isConsumableItem(item.itemKind)) return;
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
            console.info('Player is not close enough to item.');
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
                    new Messages.Notify('SHOP', 'SHOP_SOLD', [itemData.name])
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
        // NOTE: `type` is validated as 0 or 1 above, but only `type === 0`
        // has ever had a matching action here -- `type === 1` falls through
        // to broadcastSprites() with no sprite actually changed. This isn't
        // "fixed" to also call p.setSprite(1, id): player.js's setSprite()
        // documents its own `type` param as 0=Armor/1=Weapon, but this
        // whole handler is already gated (a few lines above) to only ever
        // process armor-type appearance data (itemData.type ===
        // 'armorarcher'/'armor') -- there's no weapon-appearance case this
        // packet is meant to reach, so blindly wiring type===1 to
        // setSprite(1, id) would apply an *armor* unlock's id as a *weapon*
        // sprite, which is almost certainly wrong. Also worth knowing: no
        // client code anywhere calls sendLookUpdate()/sends CW_LOOKUPDATE
        // today (grepped client/js -- only the constant/handler definitions
        // exist, no live sender), so this branch is currently unreachable
        // in practice either way. Flagging rather than guessing at intended
        // behavior with nothing to verify it against; if/when a client
        // sender for `type === 1` is added, resolve what it's actually
        // meant to represent at that point instead of here.
        if (appearance === 1) {
            if (type === 0) {
                p.setSprite(0, id);
            }
        }

        p.broadcastSprites();
    }
}

export default ItemActionHandler;
