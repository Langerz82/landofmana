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

import Entity from './entity.js';
import { Types } from '../core/common.js';
import ItemData from '../data/itemdata.js';
import Scheduler from '../core/scheduler.js';

class Item extends Entity {
    constructor(type, id, itemRoom, x, y, map) {
        const kind = itemRoom.itemKind;
        super(id, type, kind, x, y, map);
        this.isStatic = false;
        this.orientation = Types.Orientations.DOWN;
        this.experience = 0;
        this.data = ItemData.Kinds[kind];
        this.room = itemRoom;
    }

    handleDespawn(params) {
        this.blinkToken = Scheduler.schedule(() => {
            params.blinkCallback();
            this.despawnToken = Scheduler.schedule(
                params.despawnCallback,
                params.blinkingDuration
            );
        }, params.beforeBlinkDelay);
    }

    destroy() {
        Scheduler.cancel(this.blinkToken);
        Scheduler.cancel(this.despawnToken);
        this.blinkToken = null;
        this.despawnToken = null;

        if (this.isStatic) {
            this.scheduleRespawn(30000);
        }
    }

    scheduleRespawn(delay) {
        Scheduler.schedule(() => {
            if (this.respawnCallback) {
                this.respawnCallback();
            }
        }, delay);
    }

    onRespawn(callback) {
        this.respawnCallback = callback;
    }

    getState() {
        return [
            parseInt(this.id, 10),
            parseInt(this.type),
            parseInt(this.room.itemKind),
            this.data && Object.hasOwn(this.data, 'name') ? this.data.name : '',
            parseInt(this.map.index),
            parseInt(this.x),
            parseInt(this.y),
            parseInt(this.orientation),
            parseInt(this.room.itemNumber)
        ];
    }

    getName() {
        return this.data.name;
    }

    toString() {
        return (
            this.room.itemKind +
            ' ' +
            this.room.itemNumber +
            ' ' +
            this.room.itemDurability +
            ' ' +
            this.room.itemDurabilityMax +
            ' ' +
            this.room.itemExperience +
            ' ' +
            this.x +
            ' ' +
            this.y
        );
    }
}

export default Item;
