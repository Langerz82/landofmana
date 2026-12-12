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

/* global databaseHandler, log */
import BaseItemRoomStore from './baseitemroomstore.js';
import Messages from '../message.js';
import { ItemTypes } from '../common.js';
import Player from '../entity/player/player.js';
import { G_DEBUG } from '../constants.js';

// ItemRoomStore is BaseItemRoomStore plus everything that depends on who
// owns the store: `this.owner` itself, notifying that owner when a slot
// changes or the store is full, and stack-combining (`combineItem`), whose
// overflow path also has to notify an owner. Inventory (inventory.js) and
// Bank (bank.js) extend this. Equipment (equipment.js) does NOT -- it has
// its own owner-notification wiring built directly on top of
// BaseItemRoomStore instead, since its slot semantics (fixed equipment
// slots, no stacking/combining) diverge too much from putItem()/
// combineItem() below to share them.
class ItemRoomStore extends BaseItemRoomStore {
    constructor(owner, number, items) {
        super(number, items);
        this.owner = owner;
    }

    // Extends BaseItemRoomStore.setItem(): reuses its slot mutation/
    // bookkeeping, then notifies the owner with whatever it actually wrote
    // (the item, or the `{slot, itemKind: -1}` placeholder for a clear).
    setItem(index, item) {
        const result = super.setItem(index, item);
        if (result === false) return false;

        this.owner.sendPlayer(new Messages.ItemSlot(this.typeIndex, [result]));
        return true;
    }

    // Extends BaseItemRoomStore._putItem(): adds the "store full" owner
    // notification base has no concept of.
    _putItem(item) {
        const i = super._putItem(item);
        if (i < 0) {
            if (this.owner instanceof Player)
                this.owner.sendPlayer(this.fullMessage);
        }
        return i;
    }

    // FIX: an item arriving here is not in this store yet, but it can
    // still carry a stale `slot` from wherever it came from: a dropped
    // stack (copied with Object.assign) keeps the dropper's inventory
    // index, an auction listing keeps the seller's, and swapItem() hands
    // over a room from another store. combineItem() writes the merged-away
    // source back via `this.setItem(item.slot, ...)`, so a full merge
    // CLEARED -- and an overflowing merge OVERWROTE -- whatever unrelated
    // item the receiver had at that index. Reset the slot to -1 ("not
    // stored anywhere yet") for the duration of the placement, and restore
    // it if nothing was placed so a failed swap leaves the source intact.
    putItem(item) {
        const prevSlot = item.slot;
        item.slot = -1;

        const kind = item.itemKind;
        const consume = ItemTypes.isConsumableItem(kind);
        const loot = ItemTypes.isLootItem(kind);
        const craft = ItemTypes.isCraftItem(kind);

        if (consume || loot || craft) {
            // FIX: topping up a stack whose overflow needs a free slot, when
            // there is none, threw the overflow away -- e.g. picking up 50
            // arrows onto a stack of 90 with a full bag kept 10 and deleted
            // 40, and the item was still removed from the ground. Skip such a
            // stack; if nothing fits, the pick-up / purchase fails as "full"
            // and the item stays where it was.
            const hasEmpty = this.getEmptyIndex() >= 0;
            for (let i = 0; i < this.rooms.length; i++) {
                const room = this.rooms[i];
                if (
                    !hasEmpty &&
                    room &&
                    room.itemKind === item.itemKind &&
                    item.itemNumber > this.maxStack - room.itemNumber
                )
                    continue;
                if (this.combineItem(item, room)) return i;
            }
        }
        const i = this._putItem(item);
        if (i < 0) item.slot = prevSlot;
        return i;
    }

    // FIX: `item` (the source, being merged away) and `item2` (the
    // destination, already living in `this` store) used to both get
    // written back via `this.setItem(...)` -- fine for putItem()'s own
    // call below, where both items already belong to the same store, but
    // NOT for playeritems.js's swapItem(), which calls this cross-store as
    // `store2.combineItem(rs1, rs2)` to merge a stack being dragged from
    // one item store (e.g. inventory) into another (e.g. bank). In that
    // case `item` (rs1) belongs to store1, not `this` (store2) -- but its
    // own leftover/cleared value was still written via `this.setItem(slot,
    // item)`, i.e. into store2's room at store1's slot INDEX. Depending on
    // what happened to occupy that same index in store2, this either
    // silently destroyed an unrelated item there, or (in the "fully merged"
    // case, item=null) left the source item never actually removed from
    // store1 at all -- functionally duplicating it (it stays in store1
    // while an equal-or-larger stack now also exists in store2).
    // `sourceStore` (new, optional, defaults to `this` so the existing
    // single-store putItem() call site is unaffected) lets the caller
    // specify where `item` actually lives so it gets written back there
    // instead.
    combineItem(item, item2, sourceStore) {
        sourceStore = sourceStore || this;

        // PERF: putItem() (above) calls combineItem() once per occupied
        // room slot (up to maxNumber, 30) on every single item pickup/stack
        // attempt -- these two JSON.stringify calls ran unconditionally on
        // every one of those checks, so a single item pickup could pay up to
        // ~100 stringify calls of full item objects whose result was never
        // used for anything. Gated behind G_DEBUG like the equivalent
        // per-pickup/per-attempt logging elsewhere in the codebase.
        if (G_DEBUG) {
            console.info(JSON.stringify(item));
            console.info(JSON.stringify(item2));
        }

        if (!item || !item2) return false;

        if (item.itemKind !== item2.itemKind) return false;

        if (
            ItemTypes.isEquippable(item.itemKind) ||
            ItemTypes.isEquippable(item2.itemKind)
        ) {
            return false;
        }

        if (item.itemNumber === this.maxStack) return false;
        if (item2.itemNumber === this.maxStack) return false;

        let res = false;
        let slot = item.slot;
        const slot2 = item2.slot;

        const maxStack = this.maxStack;
        if (item2.itemNumber < maxStack) {
            item2.itemNumber += item.itemNumber;
            if (item2.itemNumber > maxStack) {
                item.itemNumber = item2.itemNumber - maxStack;
                item2.itemNumber = Math.min(item2.itemNumber, maxStack);
                //this.setItem(slot, null); //  NOT NEEDED.
                if (item.slot === -1) {
                    // FIX: was `this.getEmptyIndex()` -- picks a free slot
                    // number out of `this` (the destination store's
                    // layout), but `item`/`slot` here belong to
                    // `sourceStore` (which can differ from `this` -- see
                    // the FIX comment above this method), and the result is
                    // used a few lines down as `sourceStore.setItem(slot,
                    // item)`. A free index in `this`'s layout isn't
                    // necessarily free (or even in bounds) in
                    // `sourceStore`'s layout -- could silently overwrite
                    // whatever occupies that index in sourceStore. Confirmed
                    // this specific branch is unreachable via the current
                    // cross-store call site (playeritems.js's swapItem()
                    // always passes an `item` that already has a real slot
                    // -- setItem() keeps item.slot in sync with its actual
                    // room index, per this file's own invariant), but fixed
                    // as a latent footgun rather than left relying on that
                    // invariant never changing.
                    slot = sourceStore.getEmptyIndex();
                    // FIX: getEmptyIndex() returning -1 (no free room) used
                    // to fall straight through to `this.setItem(slot,
                    // item)` below with slot still -1, storing the overflow
                    // remainder under room key "-1" -- outside the normal
                    // 0..maxNumber-1 range that toString()/toStringJSON()
                    // (and the client's fixed-size inventory grid) assume.
                    // Mirror _putItem()'s own "no room" handling instead:
                    // notify the player and drop the overflow reference
                    // rather than corrupt the room map.
                    if (slot < 0) {
                        // FIX: was `this.owner`/`this.fullMessage` -- same
                        // "which store does this belong to" mistake as the
                        // getEmptyIndex() call above. The overflow item that
                        // couldn't be placed belongs to sourceStore, so the
                        // "store full" notification should go to
                        // sourceStore's owner, not this store's.
                        if (sourceStore.owner instanceof Player)
                            sourceStore.owner.sendPlayer(
                                sourceStore.fullMessage
                            );
                        item = null;
                    }
                }
            } else {
                item = null;
            }
            res = true;
        }

        if (item2.itemNumber <= 0) {
            item2 = null;
        }

        // `item` belongs to sourceStore (may differ from `this` -- see the
        // FIX comment above), `item2` always belongs to `this` (the store
        // this method was called on).
        sourceStore.setItem(slot, item);
        this.setItem(slot2, item2);
        return res;
    }
}

export default ItemRoomStore;
