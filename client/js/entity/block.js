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
import { BlockData } from '../data/entitykinddata.js';
import { game } from '../context.js';
import { G_TILESIZE } from '../constants.js';

export default class Block extends EntityMoving {
    constructor(id, type, mapIndex, kind, name, x, y) {
        super(id, type, mapIndex, kind, x, y);

        this.name = name;
    }

    getSpriteName() {
        return BlockData.getSpriteName(this.kind);
    }

    pickup(entity) {
        entity.holdingBlock = this;
        game.client.sendBlock(0, this.id, this.x, this.y);
    }

    place(entity) {
        const ts = G_TILESIZE;
        const pos = entity.nextTile();
        pos[0] = pos[0].roundTo(ts);
        pos[1] = pos[1].roundTo(ts);
        if (game.currentMap.isColliding(pos[0], pos[1])) return;

        this.setPosition(pos[0], pos[1]);
        entity.holdingBlock = null;
        game.client.sendBlock(1, this.id, this.x, this.y);
    }
}
