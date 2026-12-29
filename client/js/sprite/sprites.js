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

/* global JSZipUtils, JSZip */
import fetchJson from '../lib/fetchjson.js';
import { game } from '../context.js';

export default class Sprites {
    constructor(data) {
        const self = this;

        const $file = 'data/sprites/sprites.zip';
        JSZipUtils.getBinaryContent($file, function (err, data) {
            if (err) {
                console.error('Failed to load sprites.zip:', err);
                self.loadSpritesJSON();
                return;
            }

            JSZip.loadAsync(data)
                .then(function (zip) {
                    try {
                        // Without this, a missing or corrupt sprites.json would leave the loading
                        // screen waiting forever.
                        zip.file('sprites.json')
                            .async('string')
                            .then(function (data) {
                                self.makeSprites(data);
                                game.setSpriteJSON();
                            })
                            .catch(function (err) {
                                console.error(
                                    'Failed to load sprites.json from zip:',
                                    err
                                );
                                self.loadSpritesJSON();
                            });
                    } catch (err) {
                        console.error(JSON.stringify(err));
                        self.loadSpritesJSON();
                    }
                })
                .catch(function (err) {
                    // sprites.zip is corrupt or incomplete: load sprites.json directly instead.
                    console.error('Failed to load sprites.zip contents:', err);
                    self.loadSpritesJSON();
                });
        });
    }

    // Fallback when data/sprites/sprites.zip can't be loaded or parsed: loads
    // data/sprites/sprites.json directly instead.
    loadSpritesJSON() {
        const self = this;
        fetchJson('data/sprites/sprites.json')
            .then(function (spriteJson) {
                self.makeSprites(JSON.stringify(spriteJson));
                game.setSpriteJSON();
            })
            .catch(function (err) {
                console.error('Failed to load sprites.json fallback:', err);
            });
    }

    makeSprites(data) {
        const sprites = {};

        const spriteJson = JSON.parse(data);
        for (let id in spriteJson) {
            const sprite = spriteJson[id];
            sprites[sprite.id] = sprite;
        }

        this.sprites = sprites;

        return sprites;
    }
}
