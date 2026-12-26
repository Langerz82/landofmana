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

// No module may import itself, directly or through others: which of them runs
// first would then depend on who is imported first. Usually it is an
// `instanceof` that needs the class; check entity.type instead.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../js', import.meta.url));
const IMPORT = /^(?:import|export)\b[^;'"]*?['"](\.[^'"]+\.js)['"]/gm;

const importsOf = (file) =>
    [...fs.readFileSync(file, 'utf8').matchAll(IMPORT)]
        .map((m) => path.resolve(path.dirname(file), m[1]))
        .filter((f) => f.startsWith(ROOT + path.sep));

test('there are no import cycles', () => {
    const files = fs.readdirSync(ROOT, { recursive: true })
        .filter((f) => f.endsWith('.js'))
        .map((f) => path.join(ROOT, f));
    const done = new Set();
    const cycles = [];
    let links = 0;
    const visit = (file, trail) => {
        const at = trail.indexOf(file);
        if (at >= 0) {
            cycles.push([...trail.slice(at), file].map((f) => path.relative(ROOT, f)).join(' -> '));
            return;
        }
        if (done.has(file)) return;
        for (const next of importsOf(file)) {
            links++;
            visit(next, [...trail, file]);
        }
        done.add(file);
    };
    for (const file of files) visit(file, []);
    assert.ok(links > files.length, 'imports are found');
    assert.deepEqual(cycles, []);
});
