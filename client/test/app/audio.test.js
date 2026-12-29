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

// Sounds and music (js/audio.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/browser.js';

const { default: AudioManager } = await import('../../js/audio.js');

// An <audio> element.
class Sound {
    constructor(src = '') {
        Object.assign(this, { src, paused: true, ended: false, currentTime: 0, volume: 1, plays: 0 });
    }
    addEventListener() {}
    load() {}
    cloneNode() {
        return new Sound(this.src);
    }
    play() {
        this.paused = false;
        this.ended = false;
        this.plays++;
        return Promise.reject(new Error('not allowed yet')); // mustn't matter
    }
    pause() {
        this.paused = true;
    }
}

function setup(t, mapIndex = 0) {
    t.mock.timers.enable({ apis: ['setInterval'] });
    globalThis.document.createElement = () => new Sound();
    const game = { mapIndex, mapStatus: 2 };
    const audio = new AudioManager(game);
    const playing = () =>
        Object.entries(audio.sounds).filter(([, [s]]) => !s.paused).map(([name]) => name);
    return { game, audio, playing };
}

test('a sound can overlap itself, up to its number of copies', (t) => {
    const { audio } = setup(t);
    for (let i = 0; i < 5; i++) audio.playSound('hurt');
    assert.deepEqual(audio.sounds.hurt.map((s) => s.plays), [1, 1, 1, 1]);
    audio.sounds.hurt[2].ended = true;
    audio.playSound('hurt');
    assert.deepEqual(audio.sounds.hurt.map((s) => s.plays), [1, 1, 2, 1]);
});

test('each map has its music, which goes on between its parts', (t) => {
    const { game, audio, playing } = setup(t, 103);
    audio.updateMusic();
    assert.deepEqual(playing(), ['map1']);
    assert.match(audio.sounds.map1[0].src, /audio\/music\/map1\.ogg$/);
    game.mapIndex = 107;
    audio.updateMusic();
    assert.equal(audio.sounds.map1[0].plays, 1);
    game.mapIndex = 300;
    audio.updateMusic();
    t.mock.timers.tick(5000); // map1's fades out
    assert.deepEqual(playing(), ['map3']);
    game.mapIndex = 900; // has none
    audio.updateMusic();
    t.mock.timers.tick(5000);
    assert.deepEqual(playing(), []);
});

test('the sound setting turns music off and on, but not before the player is on a map', (t) => {
    const { game, audio, playing } = setup(t);
    game.mapStatus = 0;
    audio.toggle(true);
    assert.deepEqual(playing(), []);
    game.mapStatus = 2;
    audio.toggle(true);
    assert.deepEqual(playing(), ['map0']);
    audio.toggle(false);
    assert.deepEqual(playing(), []);
    audio.toggle(true);
    assert.deepEqual(playing(), ['map0']);
});
