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

// Mining an ore node with another weapon in hand: the hammer in the bag is equipped
// for it, and the weapon it replaced afterwards (js/game/gameinteractioncombat.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anything } from '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: ItemTypes } = await import('../../shared/js/itemtypes.js');
const { default: PlayerItems } = await import('../../shared/js/entity/player/playeritems.js');
const { default: Game } = await import('../../js/game/game.js');
const { installLocalPlayerOverrides } = await import('../../js/entity/player/playerlocalmovement.js');

const kindOf = (type) => Number(Object.keys(ItemTypes.KindData).find((kind) => ItemTypes.KindData[kind]?.type === type));
const SWORD = kindOf('sword'), HAMMER = kindOf('hammer');
const SLOT = 3; // of the hammer in the bag

// A player with a sword in hand, next to an ore node. `sent`: what the server is sent.
function setup(bag) {
    const item = (itemKind) => ({ itemKind, itemNumber: 0, itemDurability: 900 });

    const sent = [];
    let weapon = item(SWORD);
    const rooms = [null, null, null, bag && item(bag)];
    const player = Object.assign(Object.create(anything()), {
        level: 99, isStunned: false, fsm: 'IDLE', startHarvestTime: 0,
        isNextTooEntity: () => true,
        harvestOn() { this.fsm = 'HARVEST'; },
        harvestOff() { this.fsm = 'IDLE'; }
    });
    player.items = Object.assign(Object.create(PlayerItems.prototype), { getWeapon: () => weapon });
    const game = Object.assign(Object.create(Game.prototype), {
        player,
        inventory: { maxNumber: rooms.length, rooms, getItemByKind: (k) => rooms.find((r) => r?.itemKind === k) },
        // the server swaps the two items
        equipment: { equip: (it, slot) => {
            sent.push('equip ' + ItemTypes.getType(it.itemKind));
            [weapon, rooms[slot]] = [rooms[slot], weapon];
        } },
        client: { sendHarvestEntity: () => sent.push('harvest') },
        audioManager: anything(),
        showNotification: (n) => sent.push(n.slice(1).join(' '))
    });
    setGame(game);
    installLocalPlayerOverrides(player);
    return { game, player, sent, held: () => player.items.getWeaponType() };
}

const ore = { kind: 11, weaponType: 'hammer' };

test('a hammer in the bag is used for ore, then the weapon before it is back', () => {
    const { game, player, sent, held } = setup(HAMMER);
    game.makePlayerHarvestEntity(ore);
    assert.deepEqual(sent, ['equip hammer', 'harvest']);
    assert.equal(held(), 'hammer');
    player.forceStop(); // the node is used up, or the harvest was stopped
    assert.equal(held(), 'sword');
    assert.equal(game.inventory.rooms[SLOT].itemKind, HAMMER);
    player.forceStop(); // (both a despawn and WC_HARVEST end it)
    assert.deepEqual(sent, ['equip hammer', 'harvest', 'equip sword']);
});

test('without a hammer, ore is not mined', () => {
    const { game, sent, held } = setup(null);
    game.makePlayerHarvestEntity(ore);
    assert.deepEqual(sent, ['HARVEST_WRONG_TYPE hammer']);
    assert.equal(held(), 'sword');
});

test('a chest needs no swap', () => {
    const { game, sent } = setup(HAMMER);
    game.makePlayerHarvestEntity({ kind: 99, weaponType: 'any' });
    assert.deepEqual(sent, ['harvest']);
});
