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

import EntityMoving from './entitymoving/entitymoving.js';
import { Types } from '../core/common.js';

class Block extends EntityMoving {
    constructor(id, kind, x, y, map, area, name) {
        const type = Types.EntityTypes.BLOCK;
        super(id, type, kind, x, y, map);
        this.type = type;
        this.area = area;
        this.name = name;
        this.playerName = null;
        this.holder = null; // the player carrying it
    }

    isCompleted(player) {
        return !!(this.area && this.area.isCompleted && this.area.isCompleted());
    }

    getState() {
        return this._getBaseState();
    }

    update(player) {
        this.playerName = player.name;
        // Only a puzzle's blocks (area/blockarea.js) have something to update.
        // This called a `parent` that was never set, so placing a block failed
        // halfway and it stayed stuck to the player.
        if (this.area && this.area.update) this.area.update();
    }
}

export default Block;
