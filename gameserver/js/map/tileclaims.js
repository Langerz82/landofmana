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

// Tile claims: the tile each moving character on a map is heading to, so
// two characters don't path onto the same spot. One per map (MapEntities).

import { G_TILESIZE } from '../core/constants.js';

export default class TileClaims {
    // isOnMap(entity): whether the entity is still registered on the map;
    // claims of entities that have left are dropped.
    constructor(isOnMap) {
        this.isOnMap = isOnMap;
        // tile key -> Set of entities heading there
        this.claims = new Map();
    }

    _tileKey(x, y) {
        return ~~(y / G_TILESIZE) * 65536 + ~~(x / G_TILESIZE);
    }

    claim(entity, x, y) {
        const key = this._tileKey(x, y);
        if (entity.claimKey === key) return;
        this.release(entity);
        let set = this.claims.get(key);
        if (!set) {
            set = new Set();
            this.claims.set(key, set);
        }
        set.add(entity);
        entity.claimKey = key;
    }

    release(entity) {
        const key = entity.claimKey;
        if (key == null) return;
        const set = this.claims.get(key);
        if (set) {
            set.delete(entity);
            if (set.size === 0) this.claims.delete(key);
        }
        entity.claimKey = null;
    }

    // The entity (other than `except`) heading to the tile at pixel (x, y), or
    // null. A claim only counts while its owner is alive and still on a path;
    // stale ones (an owner that died or was removed mid-path) are dropped here.
    get(x, y, except) {
        const key = this._tileKey(x, y);
        const set = this.claims.get(key);
        if (!set) return null;
        let found = null;
        for (const e of set) {
            const valid =
                e.claimKey === key &&
                !e.isDead &&
                typeof e.isMovingPath === 'function' &&
                e.isMovingPath() &&
                this.isOnMap(e);
            if (!valid) {
                set.delete(e);
                if (e.claimKey === key) e.claimKey = null;
                continue;
            }
            if (e !== except && !found) found = e;
        }
        if (set.size === 0) this.claims.delete(key);
        return found;
    }
}
