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

// Blocks that players carry (js/entity/block.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: Types } = await import('../../shared/js/gametypes.js');
const { default: Block } = await import('../../js/entity/block.js');
const { default: Game } = await import('../../js/game/game.js');
const { default: Player } = await import('../../js/entity/player/player.js');
const { installClientCallbacksUpdates } = await import('../../js/clientcallback/clientcallbacksupdates.js');

const { RIGHT } = Types.Orientations;

function setup() {
    const sent = [];
    const [me, other] = [1, 2].map((id) => new Player(id, Types.EntityTypes.PLAYER, 0, 0, 'P' + id));
    const block = new Block(9, Types.EntityTypes.BLOCK, 0, 1, 'block-1');
    const entities = new Map([me, other, block].map((e) => [e.id, e]));
    const walls = new Set();
    const game = Object.assign(Object.create(Game.prototype), {
        player: me, entities, currentMap: { isColliding: (x, y) => walls.has(x + ',' + y) },
        client: { sendBlock: (...args) => sent.push(args) }
    });
    setGame(game);
    for (const p of [me, other]) {
        p.setPosition(168, 168);
        p.orientation = RIGHT;
    }
    block.setPosition(184, 168);
    const callbacks = {};
    installClientCallbacksUpdates(callbacks);
    return { game, me, other, block, sent, callbacks, walls };
}

test('another player\'s block is theirs: nothing is sent', () => {
    const { other, block, sent, callbacks } = setup();
    callbacks.onBlockModify({ id: other.id, action: 0, block: block.id });
    assert.ok(other.holdingBlock === block);
    other.setPosition(200, 168);
    assert.deepEqual([block.x, block.y], [216, 168]);
    callbacks.onBlockModify({ id: other.id, action: 1, block: block.id });
    assert.equal(other.holdingBlock, null);
    assert.deepEqual([block.x, block.y], [216, 168]);
    assert.deepEqual(sent, []);
});

test('our own is put down on a tile, and kept where there is no room', () => {
    const { game, me, block, sent, walls } = setup();
    game.playerInteract(block);
    assert.ok(me.holdingBlock === block);
    walls.add('184,168');
    game.playerInteract(block);
    assert.ok(me.holdingBlock === block, 'the server still has us carrying it');
    walls.clear();
    game.playerInteract(block);
    assert.equal(me.holdingBlock, null);
    assert.deepEqual([block.x, block.y], [184, 168]);
    assert.deepEqual(sent, [[0, 9, 184, 168], [1, 9, 184, 168]]);
});
