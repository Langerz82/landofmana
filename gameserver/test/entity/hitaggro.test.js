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
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import MobCallback from '../../js/callbacks/mobcallback.js';
import { mobState } from '../../js/core/constants.js';

test('an idle mob that is hit goes after whoever hit it', (t) => {
    const { world, map, join } = makeWorld(t);
    world.mobCallback = new MobCallback();
    const p = join('Hero');
    const mob = map.entities.addMob(1, 184, 168, null);
    mob.addAttacker(p);
    mob.mobAI.checkHitAggro(mob, p);
    assert.equal(mob.aiState, mobState.AGGRO);
    assert.equal(mob.target, p);
});
