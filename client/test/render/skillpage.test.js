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
// The skills window: each skill's level and how far it is to the next (js/skill/skilldialog.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: Types } = await import('../../shared/js/gametypes.js');
const { default: SkillDialog } = await import('../../js/skill/skilldialog.js');
const { default: SkillHandler } = await import('../../js/skill/skillhandler.js');
const { installClientCallbacksSkills } = await import('../../js/clientcallback/clientcallbacksskills.js');

const DAZE = 3;

function setup() {
    const alerts = [];
    const game = { renderer: { getUiScaleFactor: () => 2, skillFx: null }, player: { id: 1 } };
    setGame(game);
    const skillHandler = new SkillHandler(game);
    game.player.skillHandler = skillHandler;
    game.player.setSkill = (index, exp) => skillHandler.add(index, exp);
    game.skillDialog = new SkillDialog();
    const { page } = game.skillDialog;
    const detail = [];
    page.jqSkillDetail = { html: (text) => detail.push(text) };
    const exps = Array(15).fill(0);
    skillHandler.addAll(exps);
    page.setSkills(exps);
    const callbacks = { levelAlarm: (text) => alerts.push(text), levelInfo() {} };
    installClientCallbacksSkills(callbacks);
    return { game, page, detail, alerts, gain: (exp) => callbacks.onSkillXP({ count: 1, skills: [DAZE, exp] }) };
}

test('a skill\'s progress is shown, and kept up to date', () => {
    const { page, detail, alerts, gain } = setup();
    const daze = page.skills[DAZE].skill;
    page.selectedSkill = daze;
    gain(54);
    assert.match(detail.at(-1), /^Daze 1 .*<br>54\/\d+ XP$/);
    assert.deepEqual(alerts, []);
    gain(Types.skillExp[1]);
    assert.match(detail.at(-1), /^Daze 2 /);
    assert.deepEqual(alerts, ['Daze skill level 2']);
    gain(Types.skillExp[9]);
    assert.match(detail.at(-1), /^Daze 10 .*<br>Max level$/);
});

test('the window still opens, and the skill cools down, after it has gone up a level', (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const { game, page, gain } = setup();
    gain(Types.skillExp[1]);
    assert.equal(page.skills[DAZE].skill.getLevel(), 2);
    game.skillDialog.show();
    page.cooldownStart(DAZE);
});

test('a skill on two shortcuts leaves no timer running after its cooldown', (t) => {
    const { page } = setup();
    const running = new Set();
    let last = 0;
    t.mock.method(globalThis, 'setInterval', () => (running.add(++last), last));
    t.mock.method(globalThis, 'clearInterval', (id) => void running.delete(id));
    page.cooldownStart(DAZE); // (each slot starts it)
    page.cooldownStart(DAZE);
    const { skill } = page.skills[DAZE];
    skill.cooltime = 0;
    skill.cooldown();
    assert.equal(running.size, 0);
});
