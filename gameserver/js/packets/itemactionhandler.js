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
import Messages from '../message.js';
import { Types, ItemTypes } from '../common.js';
import AppearanceData from '../data/appearancedata.js';
import { PlayerEvent } from '../world/taskhandler.js';
import { G_DEBUG } from '../constants.js';
import { isNearServiceNpc } from './servicenpc.js';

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
        const self = this;
        const action = parseInt(msg[0]);

        if (this.player.isDead) return;

        // slot type, slot index, slot count.
        const slot = [Number(msg[1]), Number(msg[2]), Number(msg[3])];
        // FIX: this only bounds-checked slot type 2, and against
        // equipment's maxNumber (5) instead of that slot type's real store
        // size -- rejecting valid slots for whichever store type 2 actually
        // is. Worse, the other two slot types got no bounds check at all
        // here. itemStore[0..2] map to inventory(max 30)/bank(max 96,
        // items/bank.js)/equipment(max 5, items/equipment.js) respectively
        // -- confirmed against user/userhandler.js's handleLoadPlayerItems,
        // which is the code that actually constructs and assigns
        // itemStore[type] for type 0/1/2 (an earlier version of this
        // comment had the 1/2 order backwards: bank is slot type 1, not
        // equipment). Validate whichever store the requested slot type
        // actually is.
        const itemStore = this.player.items.itemStore[slot[0]];
        if (!itemStore || slot[1] < 0 || slot[1] >= itemStore.maxNumber) return;
        let item = null;
        if (slot[1] >= 0)
            item = this.player.items.getStoredItem(slot[0], slot[1], slot[2]);

        let slot2 = null;
        if (msg.length === 6) {
            slot2 = [Number(msg[4]), Number(msg[5])];
            // FIX: `slot` above is validated against its itemStore's
            // maxNumber, but slot2 wasn't validated at all before being
            // handed to items.swapItem(), which indexes
            // this.itemStore[slot2[0]] and then .rooms[slot2[1]] -- a
            // crafted CW_ITEMSLOT packet with an out-of-range slot2 could
            // throw deep inside swapItem(). -1 is a legitimate sentinel here
            // (see equipmenthandler.js/bankdialog.js client callers) meaning
            // "no specific target slot, let swapItem() place it wherever
            // there's room" -- swapItem() already branches on
            // `slot2[1] >= 0` for this, so only reject values that are
            // neither -1 nor a valid in-range slot.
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
            // FIX: handleInventoryEat() always consumes from the INVENTORY at
            // index slot[1], but this accepted any slot type -- eating a
            // potion from bank slot N healed the player, then removed one
            // item from inventory slot N instead (usually empty, so nothing
            // was consumed: unlimited potions from the bank). Nothing checked
            // that the item was a consumable either.
            if (slot[0] !== 0) return;
            if (!item || !ItemTypes.isConsumableItem(item.itemKind)) return;
            this.player.items.handleInventoryEat(item, slot[1]);
        } else if (action === 1) {
            // FIX: a 4-field CW_ITEMSLOT (no destination) left slot2 null,
            // and swapItem() dereferences slot2[0] straight away.
            if (!slot2) return;
            this.player.items.swapItem(slot, slot2);
        } else if (action === 2) {
            // drop item.
            this.player.items.handleStoreEmpty(slot, item);
        }
    }

    // NOTE: `item` was a bare (undeclared) assignment in the original CommonJS
    // source, which created an implicit global there; declared with `var` here
    // since ES modules are always strict mode and forbid implicit globals.
    handleLoot(message) {
        // PERF: handleLoot runs on every CW_LOOT packet -- i.e. every single
        // item pickup in the game (every mob kill's drop, every harvest node,
        // every chest). These console.info calls used to fire unconditionally,
        // unlike the equivalent per-packet logging in every other handler in
        // this codebase (movementhandler.js, combathandler.js, etc.), which is
        // gated behind G_DEBUG. Gated the same way.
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
                this.world.taskHandler.processEvent(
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

        // FIX: buying a look the account already owns took the gems again
        // (and raised the price for everyone) for nothing.
        if (this.player.user.looks[appearanceIndex] === 1) {
            this.world.looks.sendLooks(this.player);
            return;
        }
        const price = this.world.looks.prices[appearanceIndex];
        if (price !== priceClient) {
            this.ph.sendPlayer(
                new Messages.Notify('SHOP', 'SHOP_MISMATCH', [itemData.name])
            );
            this.world.looks.sendLooks(this.player);
            return;
        }

        let gemCount = 0;

        if (appearanceIndex >= 0) {
            gemCount = this.player.user.gems;

            if (G_DEBUG) console.info('gemCount=' + gemCount);

            if (gemCount >= price) {
                this.player.user.looks[appearanceIndex] = 1;
                // FIX: modifyGems() is defined on PlayerItems (player.items),
                // not directly on Player -- calling this.player.modifyGems(...)
                // threw "not a function", so appearance/gem purchases never
                // actually completed (and the gem cost was never deducted).
                this.player.items.modifyGems(-price);
                this.world.looks.prices[appearanceIndex] += 100;

                this.ph.sendPlayer(
                    new Messages.Notify('SHOP', 'SHOP_SOLD', [itemData.name])
                );
                this.world.looks.sendLooks(this.player);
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
