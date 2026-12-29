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

// Entities out of view are forgotten (js/game/game.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anything } from '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: Game } = await import('../../js/game/game.js');

test('an item on the ground is forgotten completely, and asked for again', () => {
    const game = Object.create(Game.prototype);
    const told = [];
    const [player, near, far] = [{ id: 1 }, { id: 2 }, { id: 3 }];
    Object.assign(game, {
        player, npc: {}, entities: new Map([[1, player], [2, near], [3, far]]), items: { 2: near, 3: far },
        removeObsoleteEntitiesChunk: 32, renderer: anything(), updateCameraEntity() {},
        camera: { isVisible: (e) => e === near }, client: { sendWho: (ids) => told.push(ids) }
    });
    setGame(game);
    game.removeObsoleteEntities();
    assert.deepEqual(told, [[3]]);
    assert.equal(game.getEntityById(3), undefined);
    assert.equal(game.getEntityById(2), near);
});
