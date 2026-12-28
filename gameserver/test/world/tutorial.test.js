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

// Tutorial tips: each once per character, and none that is out of date.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeWorld } from '../helpers/gameworld.js';
import { Types } from '../../js/core/common.js';
import protocol from '../../js/net/protocol.js';
import QuestData from '../../js/data/questdata.js';
import Tutorial from '../../js/quests/tutorial.js';

const RATS = '1010000023701';
const LOOT = '1010000023702';
const WELCOME = ['TUTORIAL_WELCOME', 'TUTORIAL_1', 'TUTORIAL_TALK'];
const aria = { name: 'Guide Aria', talk() {} };

function setup(t) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const w = makeWorld(t);
    // The tips sent to `p` since last asked: [key, part].
    const tips = (p) => {
        const packets = p.map.entities.broadcaster.packets.get(p.id);
        return packets.splice(0)
            .filter((m) => m[0] === Types.Messages.WC_NOTIFY && m[1] === 'TUTORIAL')
            .map((m) => m.slice(2));
    };
    const keys = (p) => tips(p).map(([key]) => key);
    const step = (p, id, name) => Tutorial.questStep(p, { id: Number(id) }, name);
    // What the userserver has of a character once they have left.
    const saved = (p) => {
        w.sent.length = 0;
        p.conn.drop();
        const save = w.sent.find((m) => m[0] === Types.UserMessages.WU_SAVE_PLAYER_DATA);
        assert.equal(protocol.check(save).reason, '');
        t.mock.timers.tick(60000); // long enough to log in again
        return save[2][1];
    };
    const join = (name, info) => {
        const p = w.join(name, { info });
        p.conn = p.connection;
        return p;
    };
    return { ...w, join, tips, keys, step, saved };
}

test('a tip that several quests name is sent once, also after logging in again', (t) => {
    const { join, keys, step, saved } = setup(t);
    const p = join('Hero', { tutorialTips: [] });
    step(p, RATS, 'ready');
    assert.deepEqual(keys(p), ['TUTORIAL_GUIDE_RETURN']);
    step(p, LOOT, 'ready');
    assert.deepEqual(keys(p), []);

    const info = saved(p);
    assert.deepEqual(info.tutorialTips, ['TUTORIAL_GUIDE_RETURN']);
    const again = join('Hero', { tutorialTips: info.tutorialTips });
    step(again, LOOT, 'ready');
    assert.deepEqual(keys(again), []);
});

test("a new step's tips take the place of the last one's still to come", (t) => {
    const { join, tips, step } = setup(t);
    const p = join('Hero', { tutorialTips: [] });
    step(p, RATS, 'reward'); // gold, level, next: 4s apart
    t.mock.timers.tick(4000);
    assert.deepEqual(tips(p), [['TUTORIAL_GUIDE_GOLD', 'STEP'], ['TUTORIAL_GUIDE_LEVEL', 'MORE']]);
    step(p, LOOT, 'start');
    t.mock.timers.tick(60000);
    assert.deepEqual(tips(p), [['TUTORIAL_GUIDE_LOOT', 'STEP'], ['TUTORIAL_GUIDE_INVENTORY', 'MORE']]);
    // never sent, so still to be seen
    assert.equal(p.tips.seen.has('TUTORIAL_GUIDE_NEXT'), false);
});

test('a quest without tips leaves those of another alone', (t) => {
    const { join, keys, step } = setup(t);
    const p = join('Hero', { tutorialTips: [] });
    step(p, RATS, 'start');
    step(p, 777, 'start');
    t.mock.timers.tick(60000);
    assert.deepEqual(keys(p), ['TUTORIAL_GUIDE_ATTACK', 'TUTORIAL_GUIDE_QUESTLOG']);
});

test('a new character is welcomed once, picking up where they left', (t) => {
    const { join, tips, keys, saved } = setup(t);
    const p = join('Hero', { tutorialTips: [] });
    Tutorial.welcome(p);
    t.mock.timers.tick(9000);
    assert.deepEqual(tips(p), WELCOME.slice(0, 2).map((key) => [key, 'WELCOME']));
    Tutorial.welcome(p); // the next map
    const info = saved(p);

    const again = join('Hero', { tutorialTips: info.tutorialTips });
    Tutorial.welcome(again);
    t.mock.timers.tick(60000);
    assert.deepEqual(keys(again), WELCOME.slice(2));
});

test('talking to Guide Aria ends the welcome, talking to others does not', (t) => {
    const { join, keys } = setup(t);
    const p = join('Hero', { tutorialTips: [] });
    Tutorial.welcome(p);
    Tutorial.talkedTo(p, { name: 'Rosen' });
    t.mock.timers.tick(3000);
    assert.deepEqual(keys(p), WELCOME.slice(0, 1));
    Tutorial.talkedTo(p, aria);
    t.mock.timers.tick(60000);
    assert.deepEqual(keys(p), []);
});

test('no welcome for a character with XP, and no tip counts as seen with the connection lost', (t) => {
    const { join, keys } = setup(t);
    const old = join('Old', { tutorialTips: [] });
    old.stats.exp.base = 50;
    Tutorial.welcome(old);
    const p = join('Hero', { tutorialTips: [] });
    Tutorial.welcome(p);
    p.connection.isClosed = true;
    t.mock.timers.tick(60000);
    assert.deepEqual(keys(old), []);
    assert.equal(p.tips.seen.size, 0);
});

test('a userserver from before tips were saved is not sent any', (t) => {
    const { join, step, saved } = setup(t);
    const p = join('Hero');
    step(p, RATS, 'ready');
    assert.equal('tutorialTips' in saved(p), false);
});

test('the beginner NPC and every tip exist', () => {
    const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
    const npcs = read('../../data/maps/map1/entity.json');
    assert.ok(JSON.stringify(npcs).includes('"name":"' + aria.name + '"'));
    const text = JSON.stringify(read('../../shared/data/lang.json'));
    const keys = Object.values(QuestData.Data).flatMap((q) => {
        const raw = q.data && q.data.raw;
        return Object.values((raw && raw.tutorial) || {}).flat();
    });
    assert.ok(keys.length > 0);
    for (const key of [...WELCOME, ...keys]) {
        assert.ok(text.includes('"' + key + '":'), key);
        assert.ok(key.length <= protocol.LIMITS.tutorialTipLenMax, key);
    }
});
