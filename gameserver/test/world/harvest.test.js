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
import Scheduler from '../../js/core/scheduler.js';
import Updater from '../../js/map/updater.js';
import { ItemTypes, Types } from '../../js/core/common.js';
import NodeData from '../../js/data/nodedata.js';
import ItemRoom from '../../js/items/itemroom.js';

const GRASS = 15, TRUNK = 294, WOOD = 320;
const LOGGING = 4; // index in shared/data/achievements.json
const kindOf = (type) => Number(Object.keys(ItemTypes.KindData).find((k) => ItemTypes.getType(Number(k)) === type));

// A player on tile (10, 10) holding a weapon of type `held`, a tree on (11, 10).
function setup(t, held) {
    const { map, join } = makeWorld(t);
    const tiles = new Array(map.width * map.height).fill(GRASS);
    tiles[10 * map.width + 11] = [GRASS, TRUNK]; // layered, as in the map files
    map.loadTileGrid(tiles);
    const p = join('Alice');
    p.items.getWeapon = p.items.equipment.getWeapon = () => new ItemRoom([kindOf(held), 1, 900, 900, 0]);
    const chop = (x, y) => {
        p.packetHandler.worldActionHandler.handleHarvest([x, y]);
        const started = p.isHarvesting;
        Scheduler.tick(Date.now() + 10000);
        return !!started;
    };
    const wood = () =>
        p.items.inventory.rooms.reduce((n, r) => n + (r && r.itemKind === WOOD ? r.itemNumber : 0), 0);
    return { map, p, chop, wood };
}

test('a tree (a layered tile) can be chopped with an axe', (t) => {
    const { p, chop, wood } = setup(t, 'axe');
    assert.equal(chop(184, 168), true);
    assert.equal(wood(), 1);
    assert.equal(p.stats.exp.logging, 10);
    assert.equal(p.achievements[LOGGING].total, 1);
    // The tile then rests for a minute.
    assert.equal(chop(184, 168), false);
});

test('a click anywhere on the tree tile next to the player counts', (t) => {
    const { map, chop, wood } = setup(t, 'axe');
    const clicks = [[176, 160], [191, 160], [191, 175], [184, 168]];
    for (const [x, y] of clicks) {
        assert.equal(chop(x, y), true, x + ',' + y);
        map.entities.harvest = {}; // no minute's rest
    }
    assert.equal(wood(), clicks.length);
});

test('no harvest on other tiles or out of reach', (t) => {
    const { p, chop } = setup(t, 'axe');
    assert.equal(chop(168, 184), false);
    p.setPosition(136, 168);
    assert.equal(chop(184, 168), false);
});

for (const [tool, skill] of [['axe', 'logging'], ['hammer', 'mining']])
    test(`a node that needs the ${tool} gives ${skill} XP`, (t) => {
        const { map, p } = setup(t, tool);
        const node = map.entities.addNode(10, 184, 168);
        Object.assign(node, { weaponType: tool, level: 1 });
        const before = { ...p.stats.exp };
        p.harvest.onHarvestEntity(node);
        // (not a minute: it would be back already)
        Scheduler.tick(Date.now() + 10000);
        assert.ok(node.isDead);
        assert.deepEqual(p.stats.exp, { ...before, [skill]: before[skill] + 10 });
    });

test('ore needs a hammer, also where the map says "any"', (t) => {
    const { map, p } = setup(t, 'sword');
    const place = (kind, weaponType) =>
        map.entities.createEntity({ type: Types.EntityTypes.NODE, kind, x: 184, y: 168, level: 1, weaponType });
    for (const { kind, name } of Object.values(NodeData.Kinds)) {
        const tool = /Coal|Iron|Ore/.test(name) ? 'hammer' : 'any';
        for (const said of [undefined, 'any']) assert.equal(place(kind, said).weaponType, tool, name);
    }
    assert.equal(place(10, 'axe').weaponType, 'axe');

    const ore = place(11, 'any');
    const packets = () => map.entities.broadcaster.packets.get(p.id) || [];
    p.harvest.onHarvestEntity(ore);
    assert.ok(!p.isHarvesting);
    assert.deepEqual(packets().filter((m) => m[2] === 'HARVEST_WRONG_TYPE').map((m) => m[3]), ['hammer']);
    // and their client is told to stop
    assert.ok(packets().some((m) => m[0] === Types.Messages.WC_HARVEST && m[2] === 2));
    Scheduler.tick(Date.now() + 10000);
    assert.ok(!ore.isDead);

    p.items.getWeapon = p.items.equipment.getWeapon = () => new ItemRoom([kindOf('hammer'), 1, 900, 900, 0]);
    p.harvest.onHarvestEntity(ore);
    assert.ok(p.isHarvesting);
    Scheduler.tick(Date.now() + 10000);
    assert.ok(ore.isDead);
});

test('no harvest without an axe', (t) => {
    const { map, p, chop } = setup(t, 'sword');
    assert.equal(chop(184, 168), false);
    const told = map.entities.broadcaster.packets.get(p.id).filter((m) => m[2] === 'HARVEST_WRONG_TYPE');
    assert.deepEqual(told.map((m) => m[3]), ['axe']); // not the sword they hold
});

// Walking with the keys: the harvest is kept until the player has stopped.
test('a harvest sent while walking with the keys starts when they stop', (t) => {
    const { map, p } = setup(t, 'axe');
    const ph = p.packetHandler;
    const updater = new Updater(map);
    const walk = () => {
        p.packetHandler.movementHandler.handleMoveEntity([0, p.id, 1, 4, p.x, p.y]);
        updater.update();
        assert.ok(p.isMoving());
        ph.worldActionHandler.handleHarvest([184, 168]);
        assert.ok(!p.isHarvesting);
    };
    // the key is let go
    walk();
    ph.movementHandler.handleMoveEntity([0, p.id, 0, 4, p.x, p.y]);
    assert.equal(p.harvestQueue, null);
    assert.ok(p.isHarvesting);
    p.harvest.cancel();
    // walking on, or somewhere else, drops it
    walk();
    ph.movementHandler.handleMoveEntity([0, p.id, 1, 3, p.x, p.y]);
    assert.equal(p.harvestQueue, null);
    assert.ok(!p.isHarvesting);
    ph.movementHandler.handleMoveEntity([0, p.id, 0, 3, p.x, p.y]);
    // they walk into something
    walk();
    map.grid[10][11] = 1;
    p.movement.updateFunction(p, 1);
    assert.equal(p.harvestQueue, null);
    assert.ok(p.isHarvesting);
    // and it is gone when they die
    p.harvest.cancel();
    walk();
    p.die();
    assert.equal(p.harvestQueue, null);
});

test('with every slot taken, wood still goes on a stack, or the player is told', (t) => {
    const { map, p, chop, wood } = setup(t, 'axe');
    const inventory = p.items.inventory;
    inventory.setItem(0, new ItemRoom([WOOD, inventory.maxStack - 1, 0, 0, 0]));
    for (let i = 1; i < inventory.maxNumber; i++)
        inventory.setItem(i, new ItemRoom([kindOf('sword'), 1, 900, 900, 0]));
    const told = () => map.entities.broadcaster.packets.get(p.id).flat();
    assert.equal(chop(184, 168), true);
    assert.equal(wood(), inventory.maxStack);
    assert.ok(told().includes('HARVEST_ADDED'));
    assert.ok(!told().includes('INVENTORY_FULL'));
    map.entities.harvest = {}; // no minute's rest
    chop(184, 168);
    assert.equal(wood(), inventory.maxStack);
    assert.ok(told().includes('INVENTORY_FULL'));
});
