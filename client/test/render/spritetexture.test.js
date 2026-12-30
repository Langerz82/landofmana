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
import '../helpers/browser.js';

class Texture {
    constructor(image) {
        this.image = image;
        this.destroyed = false;
    }
    clone() {
        return new Texture(this.image);
    }
    destroy(image) {
        this.destroyed = true;
        assert.ok(!image, 'the image itself is shared');
    }
}
Texture.from = function (path) { // the client calls it with new, as PIXI allows
    return new Texture(path);
};
class Sprite {
    constructor(texture) {
        this.texture = texture;
    }
}
globalThis.PIXI = { Texture, Sprite };

const { installRendererDrawSprites } = await import('../../js/renderer/rendererdrawsprites.js');

test('players who change to the same armor each keep a picture of their own', () => {
    const renderer = { textures: {}, gameScale: 2 };
    installRendererDrawSprites(renderer);
    const armor = (filepath) => ({ filepath, width: 64, height: 64, container: { addChild() {} } });

    const players = [1, 2].map(() => renderer.createSprite(armor('cloth.png')));
    const before = players.map((s) => s.texture);
    for (const sprite of players) renderer.changeSprite(armor('leather.png'), sprite);

    assert.deepEqual(players.map((s) => s.texture.image), ['leather.png', 'leather.png']);
    assert.notEqual(players[0].texture, players[1].texture);
    assert.ok(before.every((texture) => texture.destroyed));

    renderer.changeSprite(armor('cloth.png'), players[0]);
    assert.ok(!players[1].texture.destroyed);
    assert.ok(Object.values(renderer.textures).every((texture) => !texture.destroyed));
});
