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

// The queue of dead monsters (entity/mob/mobai.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import MobAI from '../../js/entity/mob/mobai.js';

test('a monster that fails to respawn does not hold up the others', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1760000000000 });
    const { world, map } = makeWorld(t);
    const ai = new MobAI(world, map);
    const tries = { a: 0, broken: 0, b: 0 };
    const mob = (name, fails) => ({
        id: name, kind: 1, isDead: true, respawnTime: Date.now(), spawnDelay: 1000,
        respawner: {
            execRespawn() {
                tries[name]++;
                if (fails) throw new Error('broken');
            }
        }
    });
    const broken = mob('broken', true);
    ai.mobsToRespawn = [mob('a'), broken, mob('b')];
    t.mock.timers.tick(1000);
    ai.update();
    ai.update();
    assert.deepEqual(tries, { a: 1, broken: 1, b: 1 });
    // it gets another try after its usual wait
    assert.deepEqual(ai.mobsToRespawn, [broken]);
    t.mock.timers.tick(1000);
    ai.update();
    assert.equal(tries.broken, 2);
});
