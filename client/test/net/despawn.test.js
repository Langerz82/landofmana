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

// Entities leaving the map (js/clientcallback/clientcallbacksspawn.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anything } from '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: NpcMove } = await import('../../js/entity/npcmove.js');
const { default: NpcData } = await import('../../js/data/npcdata.js');
const { installClientCallbacksSpawn } = await import('../../js/clientcallback/clientcallbacksspawn.js');

test('a moving NPC of a kind that npcs.json does not have can leave', () => {
    const KIND = 56; // as on map1
    assert.equal(NpcData.Kinds[KIND], undefined);
    const game = anything();
    setGame(game);
    const npc = new NpcMove(7, 1, 100, KIND, 'Villager');
    let died = 0;
    npc.die = () => died++;
    game.mapIndex = 100;
    game.getEntityById = (id) => (id === 7 ? npc : null);
    const callbacks = {};
    installClientCallbacksSpawn(callbacks);
    callbacks.onDespawnEntity({ id: 7, map: 100 });
    assert.equal(died, 1);
});
