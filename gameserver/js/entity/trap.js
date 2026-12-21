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

// FIX/DEAD CODE: this file, entity/trapgroup.js, and area/traparea.js make up
// the trap-damage subsystem, and none of the three is ever instantiated
// anywhere in the codebase (map/mapmanager.js -- the only place that would
// wire one up -- explicitly imports neither TrapArea nor TrapGroup; see the
// NOTE there). On top of being unwired, on()/off() below construct
// `new Messages.SwapSprite(...)`, which is commented out in message.js and
// does not exist as a real export -- so even if something did instantiate a
// Trap and call on()/off(), it would throw immediately. Guarded below so
// that failure mode is a clear console warning instead of a crash, but this
// whole subsystem should be treated as not-implemented until: (1) something
// actually wires TrapArea into mapmanager.js, and (2) Messages.SwapSprite is
// implemented for real.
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
