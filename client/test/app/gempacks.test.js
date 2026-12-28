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
import { readFileSync } from 'node:fs';
import { GEM_PACKS } from '../../shared/server/gempacks.js';

const debugHtml = readFileSync(new URL('../../debug.html', import.meta.url), 'utf8');

test('both shop windows show the prices and gems the userserver uses', () => {
    const godot = readFileSync(new URL('../../../godot-client/scripts/ui/windows/gem_shop_window.gd', import.meta.url), 'utf8');
    const text = ({ gems, price }) => gems.toLocaleString('en-US') + ' GEMS - $' + price + ' USD';
    const expected = Object.entries(GEM_PACKS).map(([name, pack]) => [name, text(pack)]);
    const web = [...debugHtml.matchAll(/<option value="(GEMS[^"]*)">([^<]*)</g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(web, expected);
    const skus = godot.slice(godot.indexOf('const SKUS'), godot.indexOf('var _user'));
    assert.deepEqual([...skus.matchAll(/\["([^"]*)", "([^"]*)"\]/g)].map((m) => [m[2], m[1]]), expected);
});
