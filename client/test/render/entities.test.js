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

// Drawing the entities, and what is left of them (js/renderer/rendererdrawentities.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anything } from '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: Mob } = await import('../../js/entity/mob.js');
const { default: Types } = await import('../../shared/js/gametypes.js');
const { default: Renderer } = await import('../../js/renderer/renderer.js');
const { installRendererDrawEntities } = await import('../../js/renderer/rendererdrawentities.js');

const sprite = () => ({
    visible: true,
    destroyed: null,
    destroy(what) {
        this.destroyed = what;
    }
});

function setup() {
    const mob = new Mob(5, Types.EntityTypes.MOB, 0, 1);
    mob.pjsSprites = [sprite()];
    const onScreen = { 5: mob };
    const shown = new Set();
    const made = [];
    const renderer = {
        camera: { forEachInScreen: (fn) => Object.keys(onScreen).forEach((id) => fn(onScreen[id], id)) },
        drawEntityName: ({ id }) => (shown.add('name' + id), made.push('name' + id)),
        showHealthBar: ({ id }) => (shown.add('bar' + id), made.push('bar' + id)),
        removeEntityName: (id) => void shown.delete('name' + id),
        removeHealthBar: (id) => void shown.delete('bar' + id),
        removeSprite() {}
    };
    installRendererDrawEntities(renderer);
    renderer.drawEntity = () => {};
    setGame({ currentMap: { currentCameraArea: null }, entities: new Map([[5, mob]]), player: null });
    return { mob, onScreen, shown, made, renderer };
}

test('a dying mob has no name or health bar, and none is made for it', () => {
    const { mob, shown, made, renderer } = setup();
    renderer.drawEntities();
    assert.deepEqual([...shown], ['name5', 'bar5']);
    mob.isDying = true;
    made.length = 0;
    renderer.drawEntities();
    renderer.drawEntities();
    assert.equal(shown.size, 0);
    assert.deepEqual(made, [], 'each is a picture of its own');
});

test('neither has one that leaves the screen or is dead at once', () => {
    const { mob, onScreen, shown, renderer } = setup();
    renderer.drawEntities();
    mob.isDead = true;
    delete onScreen[5];
    renderer.drawEntities();
    assert.equal(shown.size, 0);
    assert.equal(mob.pjsSprites[0].visible, false);
});

test('the sprite of one that is gone is taken apart, but not its picture', () => {
    globalThis.PIXI = anything();
    const { mob, renderer } = setup();
    const [own] = mob.pjsSprites;
    renderer.removeEntity(mob);
    assert.ok(own.destroyed && own.destroyed.texture, 'PIXI keeps a texture until it is destroyed');
    assert.ok(!own.destroyed.baseTexture, 'others are drawn from the same picture');
    renderer.removeEntity(mob); // (again is no problem)
});

test('leaving a map takes away every sprite but the player\'s, off screen or not', () => {
    const { mob, renderer } = setup();
    const away = new Mob(6, Types.EntityTypes.MOB, 0, 1);
    const player = { id: 1, pjsSprites: [sprite()] };
    away.pjsSprites = [sprite()];
    const sprites = [mob, away, player].map((e) => e.pjsSprites[0]);
    setGame({ player, entities: new Map([mob, away, player].map((e) => [e.id, e])) });
    Renderer.prototype.clearEntities.call(Object.assign(renderer, { skillFx: { clear() {} } }));
    assert.deepEqual(sprites.map((s) => !!s.destroyed), [true, true, false]);
});
