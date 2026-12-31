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

import '../core/serverflag.js';
import SharedEntity from '../../shared/js/entity/entity.js';
import { mapBaseIndex } from '../map/mapgroup.js';
import Messages from '../net/message.js';
import { log } from '../core/context.js';

// Where it is, and how far from something else: shared/js/entity/entity.js. Here is
// its map, and what the clients are told of it.
class Entity extends SharedEntity {
    constructor(id, type, kind, x, y, map) {
        super(id, type, kind);
        this.map = map;
        this.mapIndex = map.index;
        // The map index an NPC's quests are keyed on (questid.js): the map's
        // base index (100 for every part of map1), not its part's index, so
        // quest ids stay the same however the map is split (map/mapgroup.js).
        this.questMapIndex = mapBaseIndex(map.index);
        // A sprite to draw this one entity with instead of its kind's own
        // (the sprite the clients look up in the shared data). Set from a
        // map/entity area's spriteName; sent by Messages.Spawn.
        this.spriteOverride = null;

        // Position
        this.setPosition(Number(x), Number(y));
    }

    setPositionSpawn(x, y) {
        log.debug('setPositionSpawn - x:' + x + 'y:' + y);

        super.setPositionSpawn(x, y);
    }

    // What the clients are told when it appears: WC_SPAWN's fields for its type
    // (shared/js/packets.js).
    _getBaseState() {
        return {
            id: parseInt(this.id, 10),
            type: parseInt(this.type),
            kind: parseInt(this.kind),
            name: this.name,
            map: parseInt(this.map.index),
            x: parseInt(this.x),
            y: parseInt(this.y),
            orientation: parseInt(this.orientation || 0)
        };
    }

    getState() {
        return this._getBaseState();
    }

    spawn() {
        return new Messages.Spawn(this);
    }

    despawn() {
        return new Messages.Despawn(this);
    }
}

export default Entity;
