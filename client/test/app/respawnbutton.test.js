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
import { readFile } from 'node:fs/promises';
import RespawnButton from '../../js/ui/respawnbutton.js';
import { REVIVE_DELAY_MS } from '../../js/constants.js';

// A button on a clock of its own: tick(ms) lets time pass.
function respawnButton(t) {
    let now = 1000;
    t.mock.timers.enable({ apis: ['setInterval'] });
    t.mock.method(performance, 'now', () => now);
    const el = {
        label: 'RESPAWN',
        disabled: false,
        toggleClass(name, on) {
            if (name === 'disabled') el.disabled = on;
            return el;
        },
        text(value) {
            el.label = value;
            return el;
        }
    };
    const tick = (ms) => {
        for (let i = 0; i < ms; i += 100) {
            now += 100;
            t.mock.timers.tick(100);
        }
    };
    return { el, tick, button: new RespawnButton(el), now: () => now };
}

test('the Respawn button counts down until the server allows a revive', (t) => {
    const { el, tick, button, now } = respawnButton(t);
    const diedAt = now();
    tick(1900); // the death animation, then the window shows
    button.start(diedAt);
    assert.deepEqual([el.label, el.disabled, button.isReady()], ['RESPAWN (4)', true, false]);
    tick(3000);
    assert.deepEqual([el.label, el.disabled, button.isReady()], ['RESPAWN (1)', true, false]);
    tick(100);
    assert.deepEqual([el.label, el.disabled, button.isReady()], ['RESPAWN', false, true]);
});

test('it counts down again at the next death', (t) => {
    const { el, tick, button, now } = respawnButton(t);
    button.start(now());
    tick(REVIVE_DELAY_MS + 1000);
    assert.equal(button.isReady(), true);
    button.start(now());
    assert.deepEqual([el.label, el.disabled, button.isReady()], ['RESPAWN (5)', true, false]);
});

test('both clients wait as long as the server does', async () => {
    const delayIn = async (path) => {
        const text = await readFile(new URL('../../../' + path, import.meta.url), 'utf8');
        return Number(text.match(/const REVIVE_DELAY_MS :?= (\d+)/)[1]);
    };
    assert.equal(await delayIn('gameserver/js/packets/packethandler.js'), REVIVE_DELAY_MS);
    assert.equal(await delayIn('godot-client/scripts/core/constants.gd'), REVIVE_DELAY_MS);
});
