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

// Sprite and block state updates (onSetSprite, onBlockModify). Added to
// ClientCallbacks.prototype by clientcallbacks.js.
import Player from '../entity/player/player.js';
import AppearanceData from '../data/appearancedata.js';
import { game } from '../context.js';

export function installClientCallbacksUpdates(proto) {
    proto.onSetSprite = function ({ id, sprite0, sprite1 }) {
        const entity = game.getEntityById(id);
        if (!entity) return;

        if (entity instanceof Player) {
            entity.setSpriteByIndex(0, sprite0);
            entity.setSpriteByIndex(1, sprite1);

            game.app.bars.showLook();
        } else {
            const sprite = game.sprites[AppearanceData[sprite0].sprite];
            entity.setSprite(sprite);
        }
    };

    proto.onBlockModify = function ({ id, action, block: blockId }) {
        const entity = game.getEntityById(id);
        const block = game.getEntityById(blockId);
        if (!entity || !block) return;

        // (not block.pickup()/place(), which tell the server that we did it)
        if (action === 0) entity.holdingBlock = block;
        else if (action === 1) entity.holdingBlock = null;
    };
}
