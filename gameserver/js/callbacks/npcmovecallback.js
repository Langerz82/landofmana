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

import Messages from '../net/message.js';

class NpcMoveCallback {
    constructor() {}

    setCallbacks(entity) {
        // Marks the cell the entity is on now. The one it left is not cleared,
        // as nothing records which that was; nothing reads entitygrid today, so
        // sort that out before anything does.
        entity.onStep(function () {
            const grid = this.map.entities.entitygrid;
            if (grid[this.y]) {
                grid[this.y][this.x] = 1;
            }
        });

        entity.onRequestPath(function (x, y) {
            const path = this.map.entities.findPath(this, x, y);
            if (path && path.length > 0) {
                const msg = new Messages.MovePath(this, path);
                this.map.entities.sendNeighbours(this, msg);
                return path;
            }
            return null;
        });
    }
}

export default NpcMoveCallback;
