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
import { anything } from '../helpers/browser.js';

await import('../../js/home.js');
const { default: Game } = await import('../../js/game/game.js');
const { default: UserAlarm } = await import('../../js/app/hud/useralarm.js');

// An alert box on a clock of its own. run(ms, talking) lets time pass, with an
// NPC dialogue on screen or not; `shown` is every alert put up, in order.
function alarmBox(t) {
    t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1000000 });
    const box = new UserAlarm();
    let talking = false;
    box.jqDialogue = { length: 1, is: () => talking };
    box.jqAlarm = box.jqIcon = box.jqTitle = box.jqText = anything();
    const shown = [];
    const at = []; // when, in ms
    const start = Date.now();
    const display = box.display.bind(box);
    box.display = (a, now) => {
        shown.push(a.text);
        at.push(now - start);
        display(a, now);
    };
    const run = (ms, talk = false) => {
        talking = talk;
        // in steps: within one tick() Date.now() is already at its end
        for (let i = 0; i < ms; i += 50) t.mock.timers.tick(50);
    };
    return { box, shown, at, run };
}

test('a tip does not come back after every NPC talked to', (t) => {
    const { box, shown, run } = alarmBox(t);
    box.alert('Tutorial', 'tip', 'quest', 5000, null, 'tutorial');
    for (let i = 0; i < 10; i++) {
        run(4500); // up for 3.5s or so of its 5s
        run(4000, true);
    }
    assert.deepEqual(shown, ['tip']);
    assert.equal(box.queue.length, 0);
});

test('an alert cut short at once comes back, for the time it had left', (t) => {
    const { box, shown, run } = alarmBox(t);
    box.alert('Tutorial', 'tip', 'quest', 5000, null, 'tutorial');
    box.alert('The Story', 'story', 'quest', 4000, null, 'story');
    for (let i = 0; i < 10; i++) {
        run(i ? 2000 : 1500); // up for about 1s
        run(4000, true);
    }
    // up for 1s, 2s, 3s of its 5s, then on to the next (1s, 2s of its 4s)
    assert.deepEqual(shown, ['tip', 'tip', 'tip', 'story', 'story']);
});

test('an alert still waiting or showing is not queued twice', (t) => {
    const { box, shown, run } = alarmBox(t);
    const tip = () => box.alert('Tutorial', 'tip', 'quest', 5000, null, 'tutorial');
    tip();
    tip();
    run(3000);
    tip(); // showing
    run(20000);
    assert.deepEqual(shown, ['tip']);
    tip(); // gone by now: a new one
    run(20000);
    assert.deepEqual(shown, ['tip', 'tip']);
});

test("a new quest step's tip takes away the last one's still waiting", (t) => {
    const { box, shown, run } = alarmBox(t);
    const player = { userAlarm: box, chathandler: { addGameNotification() {} } };
    const tip = (...data) => {
        Game.prototype.showTutorialTip.apply(player, data);
        return box.queue.length;
    };
    tip('TUTORIAL_GUIDE_GOLD', 'STEP');
    run(3000); // showing
    tip('TUTORIAL_GUIDE_LEVEL', 'MORE');
    tip('TUTORIAL_GUIDE_NEXT', 'MORE');
    assert.equal(tip('TUTORIAL_STATS'), 3); // not a quest's: stays
    assert.equal(tip('TUTORIAL_GUIDE_LOOT', 'STEP'), 2);
    run(60000);
    assert.equal(shown.length, 3);

    tip('TUTORIAL_WELCOME', 'WELCOME');
    Game.prototype.onTalkTo.call(player, { name: 'Guide Aria' });
    assert.equal(box.queue.length, 0);
});

test('news does not wait behind tips, and gets a long one out of the way at half its time', (t) => {
    const { box, shown, at, run } = alarmBox(t);
    for (const tip of ['a', 'b', 'c']) box.alert('Tutorial', tip, 'quest', 12000, null, 'tutorial');
    run(2000);
    box.alert('Level Up!', 'level', 'levelup');
    run(60000);
    assert.deepEqual(shown, ['a', 'level', 'b', 'c']);
    assert.ok(at[1] <= 7500, 'shown at ' + at[1]);
});

test('a burst of news catches up, and none is shown once it is old', (t) => {
    const { box, shown, at, run } = alarmBox(t);
    for (let i = 0; i < 20; i++) box.alert('Level Up!', 'level ' + i, 'levelup');
    run(60000);
    assert.deepEqual(shown, ['level 0', 'level 1', 'level 2']);
    assert.ok(at.at(-1) < 10000);
    assert.equal(box.ticker, null);
    box.alert('Level Up!', 'new', 'levelup'); // straight away again
    run(1000);
    assert.equal(shown.at(-1), 'new');
});

test('news from during a dialogue is still shown after it, tips and story however late', (t) => {
    const { box, shown, run } = alarmBox(t);
    run(50, true);
    box.alert('The Story', 'story', 'quest', 6000, null, 'story');
    box.alert('Quest Completed', 'quest', 'quest');
    run(30000, true);
    run(30000);
    assert.deepEqual(shown, ['quest', 'story']);
});
