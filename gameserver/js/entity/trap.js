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
import Messages from '../net/message.js';
import { Types } from '../core/common.js';

// NOT IN USE: nothing creates a Trap, a TrapGroup (entity/trapgroup.js) or a
// TrapArea (area/traparea.js). Messages.SwapSprite, sent below, does not exist
// either: on()/off() log a warning instead. Both have to be done before traps
// can be switched on in map/mapmanager.js.
class Trap extends EntityMoving {
    // See block.js note: `type` is computed into a local before super() since
    // `this` cannot be touched beforehand under native ES6 class rules.
    constructor(id, kind, x, y, map, parent, name) {
        const type = Types.EntityTypes.TRAP;
        super(id, type, kind, x, y, map);
        this.type = type;
        this.parent = parent;
        this.name = name;
        this.active = true;
    }

    getState() {
        return this._getBaseState().concat([
            parseInt(this.active ? 1 : 0)
        ]);
    }

    on() {
        this.active = true;
        if (typeof Messages.SwapSprite !== 'function') {
            console.warn(
                'Trap.on() - Messages.SwapSprite is not implemented; skipping sendNeighbours.'
            );
            return;
        }
        this.map.entities.sendNeighbours(
            this,
            new Messages.SwapSprite(this.id, 1)
        );
    }

    off() {
        this.active = false;
        if (typeof Messages.SwapSprite !== 'function') {
            console.warn(
                'Trap.off() - Messages.SwapSprite is not implemented; skipping sendNeighbours.'
            );
            return;
        }
        this.map.entities.sendNeighbours(
            this,
            new Messages.SwapSprite(this.id, 0)
        );
    }
}

export default Trap;
