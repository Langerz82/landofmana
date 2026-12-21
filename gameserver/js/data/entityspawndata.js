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

import SpawnJson from '../../data/entity_spawn.json' with { type: 'json' };
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SPAWN_DATA_PATH = path.join(__dirname, '../../data/entity_spawn.json');

const EntitySpawnData = [];

let i = 0;
SpawnJson.forEach(function (value) {
    EntitySpawnData[i++] = value;
});

export function addSpawn(id, x, y) {
    EntitySpawnData.push({ id: id, x: x, y: y });
}

export function saveSpawns() {
    fs.writeFile(
        SPAWN_DATA_PATH,
        JSON.stringify(EntitySpawnData),
        function (err, data) {
            if (err) {
                return console.info(err);
            }
        }
    );
}

export { EntitySpawnData };
export default { EntitySpawnData, addSpawn, saveSpawns };
