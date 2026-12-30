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

// Code in shared/js that differs between the sides goes by IS_SERVER
// (shared/js/serverflag.js). Not set, it would quietly take the client's way on
// the server, so every module that uses such code has to import the module that
// sets it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const IMPORT = /^(?:import|export)\b[^;'"]*?['"](\.[^'"]+\.js)['"]/gm;
const FLAG = path.join(ROOT, 'shared/js/serverflag.js');

// The files `file` imports, in order. (`shared` in client/ and gameserver/ is a
// link to the folder of the same name.)
const cache = new Map();
function importsOf(file) {
    if (!cache.has(file))
        cache.set(file, [...readFileSync(file, 'utf8').matchAll(IMPORT)]
            .map((m) => path.resolve(path.dirname(file), m[1]))
            .map((f) => path.join(ROOT, path.relative(ROOT, f).replace(/^(client|gameserver)[\\/]shared[\\/]/, 'shared/')))
            .filter((f) => existsSync(f)));
    return cache.get(file);
}

function reach(file, seen = new Set()) {
    for (const next of importsOf(file)) if (!seen.has(next)) reach(next, seen.add(next));
    return seen;
}

for (const [side, setter, entry, value] of [
    ['client', 'client/js/serverflag.js', 'client/js/home.js', 'false'],
    ['gameserver', 'gameserver/js/core/serverflag.js', 'gameserver/js/main.js', 'true']
]) {
    test('the ' + side + ' sets IS_SERVER before anything that reads it', () => {
        const setFile = path.join(ROOT, setter);
        assert.match(readFileSync(setFile, 'utf8'), new RegExp('^setServerFlag\\(' + value + '\\);', 'm'));
        assert.equal(importsOf(path.join(ROOT, entry))[0], setFile, entry + ' imports it first');

        const js = path.join(ROOT, side, 'js');
        const files = readdirSync(js, { recursive: true })
            .map((f) => path.join(js, f))
            .filter((f) => f.endsWith('.js') && !/[\\/]lib[\\/]|compress\.js$/.test(f));
        let users = 0;
        for (const file of files) {
            const used = reach(file);
            if (file === setFile || !used.has(FLAG)) continue;
            users++;
            assert.ok(used.has(setFile), path.relative(ROOT, file) + ' uses shared code that reads IS_SERVER: import ' + setter);
        }
        assert.ok(users > 10, 'users are found');
    });
}

test('shared code imports nothing from one side', () => {
    const shared = path.join(ROOT, 'shared/js');
    for (const name of readdirSync(shared, { recursive: true }).filter((f) => f.endsWith('.js')))
        for (const file of importsOf(path.join(shared, name)))
            assert.ok(file.startsWith(shared + path.sep), name + ' imports ' + path.relative(ROOT, file));
});
