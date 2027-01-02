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

// Speech bubbles over the entities (js/renderer/bubble.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: BubbleManager } = await import('../../js/renderer/bubble.js');

test('the next thing someone says replaces what their bubble says', () => {
    const shown = new Map(); // (the renderer keeps the bubble it has made for an id)
    setGame({
        renderer: {
            drawBubble: ({ id, content }) => void (shown.has(id) || shown.set(id, content)),
            removeBubble: ({ id }) => void shown.delete(id)
        }
    });
    const bubbles = new BubbleManager();
    bubbles.create({ id: 1 }, 'hello', 1000);
    bubbles.create({ id: 2 }, 'hi', 1000);
    bubbles.create({ id: 1 }, 'anyone selling a bow?', 3000);
    assert.deepEqual([...shown].sort(), [[1, 'anyone selling a bow?'], [2, 'hi']]);
    bubbles.update(6500); // the first one's time is over, not the second's
    assert.deepEqual([...shown], [[1, 'anyone selling a bow?']]);
    bubbles.update(8500);
    assert.equal(shown.size, 0);
});
