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

// The monsters that the quests name live on the quest's own map, at the levels it names.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Quests from '../../shared/data/quests.json' with { type: 'json' };
import { Types } from '../../js/core/common.js';
import { parseQuestId } from '../../js/quests/questid.js';

const MAPS = path.resolve(import.meta.dirname, '../../data/maps');

// [lowest, highest] of each of a map's areas with monsters of that kind.
function levelsOf(mapName, kind) {
    const { mobAreas } = JSON.parse(fs.readFileSync(path.join(MAPS, mapName, 'entityarea.json'), 'utf8'));
    return mobAreas
        .filter((area) => String(area.include || '').split(',').includes(String(kind)))
        .map((area) => String(area.level).split('-').map(Number))
        .map((levels) => [levels[0], levels.at(-1)]);
}

test('the monsters of every quest are on its map, at its levels', () => {
    const missing = [];
    let checked = 0;
    for (const [id, { name, object }] of Object.entries(Quests)) {
        if (object?.type !== Types.EntityTypes.MOB || !object.level) continue;
        checked++;
        // (map 100 is map1)
        const mapName = 'map' + parseQuestId(id).mapIndex / 100;
        const [min, max] = object.level;
        if (!levelsOf(mapName, object.kind).some(([low, high]) => low <= max && high >= min))
            missing.push(`${id} ${name}: kind ${object.kind}, level ${min}-${max}`);
    }
    assert.ok(checked > 100, 'checked only ' + checked);
    assert.deepEqual(missing, []);
});
