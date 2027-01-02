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
import fs from 'node:fs';
import path from 'node:path';
import { makeWorld } from '../helpers/gameworld.js';
import MapEntityStore from '../../js/map/mapentitystore.js';
import SpawnCommands from '../../js/packets/admin/spawncommands.js';
import { mapDataFile } from '../../js/map/mapgroup.js';

// A map whose data files are in a folder of its own, deleted afterwards.
let made = 0;
function mapWithFile(t, file, text) {
    const { map, world } = makeWorld(t);
    world.npcMoveCallback = { setCallbacks() {} };
    map.name = map.groupName = 'zz_test_' + process.pid + '_' + ++made;
    const full = mapDataFile(map.name, file);
    t.after(() => fs.rmSync(path.dirname(full), { recursive: true, force: true }));
    if (text !== undefined) {
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, text);
    }
    return { map, read: () => fs.readFileSync(full, 'utf8') };
}

const NPC = { type: 'npcmove', kind: 1, x: 100, y: 100 };
const AREA = { x: 32, y: 32, width: 64, height: 64, count: 0 };
const TYPO = '[{ "id": 1, "type": "npcmove", "kind": 1, "x": 100, "y": 100 },]';

test("/spawn leaves an entity.json that can't be read alone", async (t) => {
    for (const text of [TYPO, '{}', '']) {
        const { map, read } = mapWithFile(t, 'entity.json', text);
        const store = new MapEntityStore(map);
        store.load();
        const there = map.entities.entities.size;
        assert.match(store.add({ ...NPC }).error, /can't be read/);
        assert.equal(map.entities.entities.size, there);
        await store.save();
        assert.equal(read(), text);
    }
});

test('/spawn adds to entity.json, and makes one for a map without', async (t) => {
    for (const [text, count] of [[undefined, 1], [JSON.stringify([{ id: 1, ...NPC }]), 2]]) {
        const { map, read } = mapWithFile(t, 'entity.json', text);
        const store = new MapEntityStore(map);
        store.load();
        assert.ok(store.add({ ...NPC }).entity);
        await store.save();
        assert.equal(JSON.parse(read()).length, count);
    }
});

test("/addarea leaves an entityarea.json that can't be read alone", (t) => {
    const text = '{ "mobAreas": [], "entityAreas": [,] }';
    const { map, read } = mapWithFile(t, 'entityarea.json', text);
    assert.equal(map.addAdminArea('entity', AREA), null);
    assert.equal(read(), text);
});

test('/spawn node weapon= is kept, also after a restart', async (t) => {
    const { map, read } = mapWithFile(t, 'entity.json', '[]');
    const said = [];
    const admin = Object.assign(Object.create(SpawnCommands.prototype), {
        player: { x: 104, y: 104, map }, store: () => store, reply: (text) => said.push(text)
    });
    const store = new MapEntityStore(map);
    store.load();
    const weapons = () => [...map.entities.entities.values()].filter((e) => e.kind === 10).map((e) => e.weaponType);
    admin.handleSpawn('node 10 weapon=Hammer');
    admin.handleSpawn('node 10');
    assert.match(said[0], /weapon hammer/);
    assert.deepEqual(weapons(), ['hammer', 'hammer']); // ore: a hammer by default
    said.length = 0;
    admin.handleSpawn('node 10 weapon=spoon');
    admin.handleSpawn('mob 1 weapon=axe');
    assert.deepEqual(said, ['weapon must be one of any, axe, hammer, got "spoon".', 'weapon= only applies to node.']);
    await store.save();
    assert.deepEqual(JSON.parse(read()).map((r) => r.weaponType), ['hammer', undefined]);

    map.entities.entities.clear();
    new MapEntityStore(map).load();
    assert.deepEqual(weapons(), ['hammer', 'hammer']);
});
