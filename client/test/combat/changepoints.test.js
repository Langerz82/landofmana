// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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

// Health as the server sends them (clientcallbackscombat.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: Character } = await import('../../js/entity/character/character.js');
const { default: Types } = await import('../../shared/js/gametypes.js');
const { installClientCallbacksCombat } = await import('../../js/clientcallback/clientcallbackscombat.js');

function setup() {
    const entities = {};
    const texts = [];
    const add = (id) => {
        entities[id] = Object.assign(Object.create(Character.prototype), {
            id, x: 0, y: 0, deaths: 0,
            stats: { hp: 300, hpMax: 300 },
            die() {
                this.isDying = true;
                this.deaths++;
            }
        });
        return entities[id];
    };
    const me = add(1);
    const bob = add(2);
    setGame({
        player: me,
        getEntityById: (id) => entities[id],
        infoManager: { addDamageInfo: (text) => void texts.push(text) },
        camera: { isVisible: () => false },
        updateBars() {}
    });
    const callbacks = {};
    installClientCallbacksCombat(callbacks);
    const damage = (hpMod, hp, hpMax, isAttack = 1) =>
        callbacks.onCharacterDamage({ source: 1, target: 2, orientation: 1, change: hpMod, hp, hpMax, crit: 0, isAttack, effects: [] });
    return { bob, texts, callbacks, damage };
}

test('a player who levelled up does not die here while alive on the server', () => {
    const { bob, callbacks, damage } = setup();
    callbacks.onCharacterChangePoints({ id: 2, bars: [620, 620, 0] }); // levelled up
    assert.deepEqual(bob.stats, { hp: 620, hpMax: 620 });
    damage(-300, 320, 620);
    assert.deepEqual([bob.stats.hp, bob.deaths], [320, 0]);
    damage(-320, 0, 620);
    damage(0, 0, 620, 0);
    assert.deepEqual([bob.stats.hp, bob.deaths], [0, 1]); // and only once
});

test('another bar can be added: it is kept, drawn, and is no damage', (t) => {
    Types.Bars.push('ep');
    t.after(() => Types.Bars.pop());
    const { bob, texts, callbacks } = setup();
    callbacks.onCharacterChangePoints({ id: 2, bars: [300, 300, 0, 0, 60, -35] });
    assert.deepEqual(bob.stats, { hp: 300, hpMax: 300, ep: 0, epMax: 60 });
    assert.deepEqual([texts, bob.deaths], [[], 0]);
});

test('"miss" is shown for an attack that missed, and nothing else', () => {
    const { texts, callbacks, damage } = setup();
    callbacks.onCharacterChangePoints({ id: 2, bars: [300, 300, 0] }); // nothing changed
    damage(0, 300, 300, 0); // not an attack
    assert.deepEqual(texts, []);
    damage(0, 300, 300);
    damage(-20, 280, 300);
    assert.deepEqual(texts, ['miss', 20]);
});
