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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anything } from '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: QuestHandler } = await import('../../js/quest/questhandler.js');

test('names in the quest log are text, not HTML', () => {
    const game = anything();
    game.player = { quests: { 7: {
        id: 7, type: 6, status: 0, count: 0, object: { count: 5 }, summary: 'Reach level 5 (return to <img src=x onerror=alert(1)>)'
    } } };
    game.spritesets = [{}];
    setGame(game);
    const log = new QuestHandler(game);
    log.renderStory = () => {};
    let html = '';
    log.jqQuestLogInfoBody = { find: () => ({ remove() {} }), append: (row) => (html += row) };
    log.questReloadLog();
    assert.match(html, /return to &lt;img src=x onerror=alert\(1\)&gt;/);
    assert.ok(!html.includes('<img'));
});
