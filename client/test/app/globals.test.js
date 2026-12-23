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
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import '../helpers/browser.js';
import { releasePage } from '../../build.js';
import { moduleGlobals, optionalGlobals, pageGlobals } from '../../eslint.globals.js';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(fileURLToPath(new URL(path, root)), 'utf8');

// The client's own source files (not libraries, the bundle or build.js), as
// { path, code } with the comments blanked out, plus the names in their
// "/* global ... */" comments.
const sources = readdirSync(fileURLToPath(new URL('js/', root)), { recursive: true })
    .map((path) => 'js/' + path.replaceAll('\\', '/'))
    .filter((path) => path.endsWith('.js') && !/^js\/(lib\/|compress\.js$|build\.js$)/.test(path))
    .map((path) => {
        const text = read(path);
        const declared = [...text.matchAll(/\/\*\s*globals?\s([^*]*)\*\//g)].flatMap((m) =>
            m[1].split(',').map((name) => name.trim()).filter(Boolean)
        );
        const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
        return { path, declared, code };
    });

// Runs everything index.html's bundle runs at start-up, in the same order.
await import('../../js/home.js');
const { default: Types } = await import('../../shared/js/gametypes.js');
const { default: ItemTypes } = await import('../../shared/js/itemtypes.js');
const { default: Utils } = await import('../../js/utils.js');

test('index.html and debug.html load every library the code reads as a global', () => {
    const debugHtml = read('debug.html');
    const pages = { 'debug.html': debugHtml, 'index.html': releasePage(debugHtml) };
    for (const page in pages) {
        const html = pages[page].replace(/<!--[\s\S]*?-->/g, '');
        const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
        for (const [name, file] of Object.entries(pageGlobals))
            assert.ok(scripts.includes(file), page + ' does not load ' + file + ', which sets ' + name);
        for (const file of scripts)
            if (!/^https?:|^js\/compress\.js$/.test(file)) assert.ok(read(file).length > 0, file);
    }
});

test('the modules load every library they read as a global', () => {
    for (const [name, file] of Object.entries(moduleGlobals))
        assert.ok(name in globalThis, name + ' is not set (it should come from ' + file + ')');
});

test('the client sets no globals of its own', () => {
    // Only main.js does, and only with "debug": 1, for the browser's console.
    for (const { path, code } of sources) {
        const set = [...code.matchAll(/(?<![\w$.])(?:window|globalThis)\.([\w$]+)\s*=(?!=)/g)]
            .map((m) => m[1])
            .filter((name) => !name.startsWith('on'));
        const allowed = path === 'js/main/main.js' ? ['app', 'game', 'console'] : [];
        assert.deepEqual(set.filter((name) => !allowed.includes(name)), [], path);
    }
});

test('/* global */ comments only name globals that exist', () => {
    // ESLint believes these comments, so a wrong one hides a missing library.
    const known = { ...pageGlobals, ...moduleGlobals, ...optionalGlobals };
    for (const { path, declared } of sources)
        for (const name of declared)
            assert.ok(Object.hasOwn(known, name), path + ' declares ' + name + ', which is not in eslint.globals.js');
});

test('every Types., ItemTypes. and Utils. name used in the code exists', () => {
    // A misspelt one is just undefined: WC_SKILLXP for WC_SKILL_XP once meant
    // every skill XP message was ignored.
    const objects = { Types, ItemTypes, Utils };
    const missing = [];
    for (const { path, code } of sources) {
        for (const m of code.matchAll(/(?<![\w$.])(Types|ItemTypes|Utils)\.([A-Za-z_$][\w$]*)(?:\.([A-Za-z_$][\w$]*))?/g)) {
            const [, object, member, key] = m;
            if (/^\s*=(?!=)/.test(code.slice(m.index + m[0].length))) continue; // sets it
            const value = objects[object][member];
            const isEnum = value && typeof value === 'object' && !Array.isArray(value);
            if (value === undefined || (key && isEnum && !(key in value))) missing.push(path + ': ' + m[0]);
        }
    }
    assert.deepEqual(missing, []);
});
