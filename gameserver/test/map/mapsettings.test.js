// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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
// A map's own settings: data/maps/<map>/map.json (map/mapgroup.js readGroupSettings()).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import GameMap from '../../js/map/map.js';
import { mapDataFile, readGroupSettings } from '../../js/map/mapgroup.js';

// A map of one tile, with `json` for its map.json.
function load(t, json) {
    for (const level of ['info', 'debug', 'error']) t.mock.method(console, level, () => {});
    const name = 'zz_settings_' + process.pid + '/part';
    const file = mapDataFile(name, 'map.json');
    t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }));
    if (json !== undefined) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, json);
    }
    const map = Object.assign(Object.create(GameMap.prototype), { name, index: 901, readyFunc() {} });
    map.initMap({ width: 1, height: 1, data: [0], collision: [0], doors: [], checkpoints: [], mobAreas: [], entityAreas: [] });
    return map;
}

test('players can attack each other on map3', () => {
    assert.equal(readGroupSettings('map3').pvp, true);
});

test('every part of a map has its setting', (t) => {
    assert.equal(load(t, '{ "pvp": true }').pvp, true);
});

test('without one, or with a broken one, there is no PvP', (t) => {
    assert.equal(load(t).pvp, false);
    assert.equal(console.error.mock.callCount(), 0);
});

for (const json of ['{ "pvp": tru', '{ "pvp": "no" }', 'null'])
    test('nor with ' + json, (t) => {
        assert.equal(load(t, json).pvp, false);
    });
