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

// The lists a whole world shares, saved to the userserver: it refuses a list with
// one bad entry whole, so the gameserver leaves that entry out (protocol.repairWorldList).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import protocol from '../../js/net/protocol.js';
import Looks from '../../js/world/looks.js';

const listing = (seller, fields = {}) => ({
    seller, price: 5, item: { kind: 200, count: 1, durability: 900, durabilityMax: 900, experience: 0, ...fields }
});

function setup(t) {
    const { world, sent } = makeWorld(t);
    sent.length = 0;
    console.error.mock.resetCalls();
    const errors = () => console.error.mock.calls.map((c) => String(c.arguments[0]));
    // The one message sent, which the userserver takes.
    const saved = () => {
        assert.equal(sent.length, 1);
        assert.equal(protocol.check(sent[0]).reason, '');
        return sent[0].slice(1);
    };
    return { world, sent, saved, errors, link: world.userServer };
}

test('a list with nothing wrong goes out as it is', (t) => {
    const { link, saved, errors } = setup(t);
    link.sendAuctionsData([listing('Ann'), listing('Bob')]);
    assert.deepEqual(saved(), [listing('Ann'), listing('Bob')]);
    assert.deepEqual(errors(), []);
});

test('one bad auction does not stop the others from being saved', (t) => {
    const { link, saved, errors } = setup(t);
    const list = [listing('Ann'), listing('Bob', { durabilityMax: NaN }), listing('Cat', { experience: 1e12 })];
    link.sendAuctionsData(list);
    assert.deepEqual(saved(), [
        listing('Ann'), listing('Cat', { experience: protocol.LIMITS.itemExperienceMax })
    ]);
    // logged in full, and the live list is left alone
    assert.ok(errors().some((e) => e.includes('NOT SAVED') && e.includes('"seller":"Bob"')));
    assert.equal(list.length, 3);
    assert.equal(list[2].item.experience, 1e12);
});

test('one bad ban does not stop the others from being saved', (t) => {
    const { link, saved } = setup(t);
    const banTime = Date.now() + 1000;
    link.sendBansData([{ username: 'alice', banTime }, { username: 'x', banTime }, { username: 'bob', banTime }]);
    assert.deepEqual(saved(), [[{ username: 'alice', banTime }, { username: 'bob', banTime }]]);
});

test('a bad member does not cost the others their guild', (t) => {
    const { link, saved } = setup(t);
    link.sendGuildsData(JSON.stringify([
        [1, 'Knights', 'Ann', ['Ann', 'x', 'Bob']], [2, 'Rogues', '?', ['?', 'Cat']], [3, 'Empty', 'x', ['x']]
    ]));
    assert.deepEqual(JSON.parse(saved()[0]), [
        [1, 'Knights', 'Ann', ['Ann', 'Bob']], [2, 'Rogues', 'Cat', ['Cat']]
    ]);
});

test('look prices are kept in range, each in its place', (t) => {
    const { link, saved } = setup(t);
    link.sendLooksData([0, 1e9, 500]);
    assert.deepEqual(saved(), [[0, protocol.LIMITS.playerLooksTotalCost, 500]]);
});

test('a look added since the last save has its starting price', (t) => {
    const { world, saved } = setup(t);
    const looks = new Looks();
    const starting = looks.prices.slice();
    looks.load([7, null, 9]);
    assert.deepEqual(looks.prices, [7, starting[1], 9, ...starting.slice(3)]);
    looks.save(world);
    assert.deepEqual(saved(), [looks.prices]);
});

test('look prices are not saved before the saved ones have arrived, and those then count', (t) => {
    const { world, sent } = setup(t);
    const looks = new Looks();
    assert.equal(looks.save(world), true);
    assert.deepEqual(sent, []);
    looks.load([7, 8]);
    assert.deepEqual(looks.prices.slice(0, 2), [7, 8]);
    // the link came back: the ones here are newer
    looks.load([1, 2]);
    assert.deepEqual(looks.prices.slice(0, 2), [7, 8]);
});

test('a world with no saved look prices yet saves its starting ones', (t) => {
    const { world, saved } = setup(t);
    const looks = new Looks();
    looks.load([]);
    looks.save(world);
    assert.deepEqual(saved(), [new Looks().prices]);
});
