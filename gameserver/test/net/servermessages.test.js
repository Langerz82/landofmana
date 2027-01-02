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

// shared/test/servermessages.json: what the server sends in a few situations,
// and what a client must make of it. Here the messages in it are checked to be
// the ones the server really sends; the web client (client/test/net/
// servermessages.test.js) and the Godot client (godot-client/tests/
// server_messages_test.gd) then each check that they show what "expect" says.
//
// "expect": Bob's health afterwards, how often he died, the numbers
// and texts over the two of them, the chat lines, and the achievements shown as
// completed.
//
// After changing a message, or to add a situation (here, then "expect" by hand):
//     UPDATE=1 node --test test/net/servermessages.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Types from '../../shared/js/gametypes.js';
import { makeWorld } from '../helpers/gameworld.js';

const FILE = new URL('../../shared/test/servermessages.json', import.meta.url);
const M = Types.Messages;
const POINTS = [M.WC_CHANGEPOINTS, M.WC_DAMAGE];

const levelUp = (p) => p.progression.incExp(Types.expForLevel[4] + 1);
const count = (viewer, event) =>
    viewer.world.taskHandler.processEvent(viewer, { object: { kind: 1, level: 1 }, ...event });

// name: [the message types to keep, what happens, what happened before it].
// `viewer` is who gets the messages, `bob` who it is about.
const SITUATIONS = {
    'levels up, then takes a hit': [POINTS, ({ viewer, bob }) => {
        levelUp(bob);
        bob.onDamage(viewer, 300, 0, 0, true);
    }],
    'is killed': [POINTS, ({ viewer, bob }) => bob.onDamage(viewer, 1000, 1, 0, true)],
    'an attack misses': [POINTS, ({ viewer, bob }) => bob.onDamage(viewer, 0, 0, 0, true)],
    'dies of the poison of someone who has left': [
        POINTS,
        ({ bob, gone }) => bob.onDamage(gone, 1000, 0, 0, false),
        (scene) => scene.leave('Cara')
    ],
    'poison takes nothing': [POINTS, ({ viewer, bob }) => bob.onDamage(viewer, 0, 0, 0, false)],
    'respawns': [POINTS, ({ bob }) => bob.respawn(), ({ viewer, bob }) => bob.onDamage(viewer, 1000, 0, 0, true)],
    'chats': [[M.WC_CHAT], ({ say }) => say('hello all')],
    'chats in blue': [[M.WC_CHAT], ({ say }) => say('// hello all')],
    'chats in orange, as someone else': [[M.WC_CHAT], ({ say }) => say('/// Viewer: I quit')],
    'whispers': [[M.WC_CHAT], ({ say }) => say('/w Viewer psst')],
    'makes up a line of the server': [[M.WC_CHAT], ({ say }) => say('/1 [SERVER] hello')],
    'an achievement gets closer': [[M.WC_ACHIEVEMENT], ({ viewer }) => count(viewer, { eventType: Types.EventType.DAMAGE, count: 5 })],
    'an achievement is completed': [[M.WC_ACHIEVEMENT], ({ viewer }) => count(viewer, { eventType: Types.EventType.DAMAGE, count: 1000 })]
};

function play(t, [types, happen, before]) {
    const { map, join } = makeWorld(t);
    const viewer = join('Viewer');
    const bob = join('Bob');
    const say = (text) => {
        bob.chatCooldown.tryUse = () => true;
        bob.connection.receive([M.CW_CHAT, text]);
    };
    const scene = { viewer, bob, say, gone: null };
    scene.leave = (name) => {
        scene.gone = join(name);
        scene.gone.connection.drop();
        assert.ok(!map.entities.getEntityById(scene.gone.id));
    };
    if (before) before(scene);
    const { hp, hpMax } = bob.stats;
    const was = { hp, hpMax, dead: bob.isDead };
    const queue = map.entities.broadcaster.packets.get(viewer.id);
    queue.length = 0;
    happen(scene);
    // The ids are different every time: 1 is the viewer, 2 is Bob, 3 is who has left.
    const ids = new Map([[viewer.id, 1], [bob.id, 2], [scene.gone?.id, 3]]);
    const id = (v) => ids.get(v) ?? v;
    return {
        bob: was,
        messages: queue.filter((m) => types.includes(m[0])).map((m) => m.map(id))
    };
}

test('the messages the clients are tested with are the ones the server sends', async (t) => {
    const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const played = [];
    for (const [name, situation] of Object.entries(SITUATIONS))
        await t.test(name, (t) => void played.push({ name, ...play(t, situation) }));
    if (process.env.UPDATE) {
        const expect = (name) => saved.find((s) => s.name === name)?.expect ?? {};
        const lines = played.map((s) => ' ' + JSON.stringify({ ...s, expect: expect(s.name) }));
        fs.writeFileSync(FILE, '[\n' + lines.join(',\n') + '\n]\n');
        return;
    }
    assert.deepEqual(saved.map(({ name, bob, messages }) => ({ name, bob, messages })), JSON.parse(JSON.stringify(played)));
});
