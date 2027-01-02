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

// Our own player walking on the keys (js/entity/player/playerlocalmovement.js), with
// the real clock: what happens when the keys come quickly after one another.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anything } from '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: Types } = await import('../../shared/js/gametypes.js');
const { default: Game } = await import('../../js/game/game.js');
const { default: Player } = await import('../../js/entity/player/player.js');
const { default: Updater } = await import('../../js/updater/updater.js');
const { installLocalPlayerOverrides } = await import('../../js/entity/player/playerlocalmovement.js');

const { UP, LEFT, RIGHT } = Types.Orientations;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A player on an empty map, in the middle of tile (20, 20), who walks as in the game.
function setup(t) {
    const player = new Player(1, Types.EntityTypes.PLAYER, 0, 0, 'Me');
    const game = Object.assign(Object.create(Game.prototype), {
        player, started: true, mapStatus: 2, currentTime: 0, client: anything(),
        currentMap: { isColliding: () => false }, camera: { entities: {} }, checkTeleportOnStep: null
    });
    setGame(game);
    installLocalPlayerOverrides(player);
    player.animate = () => {};
    player.setPosition(328, 328);
    const sent = [];
    player.sendMove = (state) => sent.push(state);
    player.onKeyMove((state) => player.sendMove(state));
    const updater = new Updater(game);
    const timer = setInterval(() => {
        updater.updatePlayerKeyMovement(player);
        if (player.movement.inProgress) player.movement.step();
    }, 5);
    t.after(() => {
        player.move(player.orientation, false);
        clearInterval(timer);
        clearTimeout(player.moveRetryTimeout);
    });
    return { player, sent };
}
const isOnTile = (p) => p.x % 16 === 8 && p.y % 16 === 8;

test('a key held right after another was tapped walks', async (t) => {
    const { player } = setup(t);
    player.move(LEFT, true);
    player.move(LEFT, false);
    await sleep(40);
    player.move(RIGHT, true);
    await sleep(600);
    assert.equal(player.orientation, RIGHT);
    assert.ok(player.x > 328, 'standing still with the key held');
});

test('one let go of again before its turn came does not', async (t) => {
    const { player } = setup(t);
    player.move(LEFT, true);
    player.move(LEFT, false);
    await sleep(40);
    player.move(RIGHT, true);
    await sleep(40);
    player.move(RIGHT, false);
    await sleep(400);
    assert.deepEqual([player.x, player.y], [328, 328]);
});

test('a turn soon after setting off is taken, on a tile', async (t) => {
    const { player } = setup(t);
    player.move(RIGHT, true);
    await sleep(125); // (it sets off after 100 ms)
    assert.ok(player.isMoving());
    player.move(UP, true);
    await sleep(900);
    assert.equal(player.orientation, UP);
    assert.ok(player.y < 328, 'the turn was lost');
    assert.equal(player.x % 16, 8);
});

test('turning back to the way of the step being taken walks on', async (t) => {
    const { player, sent } = setup(t);
    player.move(RIGHT, true);
    await sleep(300);
    const starts = sent.filter((state) => state === 1).length;
    // another key was tapped meanwhile
    player.move(UP, true);
    player.move(UP, false);
    player.move(RIGHT, true);
    await sleep(500);
    assert.equal(player.orientation, RIGHT);
    assert.ok(player.x > 328 + 32);
    assert.equal(player.y, 328);
    assert.equal(sent.filter((state) => state === 1).length, starts, 'no stop, so no new start');
    player.move(RIGHT, false);
    await sleep(250);
    assert.ok(isOnTile(player) && !player.isMoving());
});
