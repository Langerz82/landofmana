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
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { anything } from '../helpers/browser.js';

await import('../../js/home.js');
const { default: lang } = await import('../../js/data/langdata.js');
const { default: ANSWERS } = await import('../../js/app/answers.js');
const { default: App } = await import('../../js/app/app.js');
const screens = {};
for (const name of ['login', 'register', 'forgot', 'settings', 'invite', 'character']) {
    const module = await import('../../js/app/screens/' + name + 'screen.js');
    screens[name === 'character' ? 'characters' : name] = module.default;
}

// An App whose screens only check that the methods called on them exist and
// that the texts they're given do. `open`: the screen that's open.
function makeApp(open, shown) {
    const app = { userclient: {}, user: { username: 'bob' } };
    const checkKey = (key) => assert.ok(lang.data[key], 'lang.json has no ' + key);
    for (const name in screens) {
        app[name] = new Proxy({}, {
            get(_, member) {
                if (member === 'isOpen') return () => name === open;
                if (member === 'fields') return [];
                if (/^jq/.test(member)) return anything();
                assert.equal(typeof screens[name].prototype[member], 'function', name + '.' + member);
                return (...args) => {
                    shown.push(name + '.' + member);
                    for (const arg of args) if (/^[A-Z]+_[A-Z_]+$/.test(arg)) checkKey(arg);
                };
            }
        });
    }
    for (const member of ['showError', 'closedBecause', 'text'])
        app[member] = (key) => {
            assert.equal(typeof App.prototype[member], 'function');
            checkKey(key);
            shown.push(member);
        };
    app.showFormError = (field, text) => void shown.push(text);
    app.accountFields = () => [];
    return app;
}

test('every answer does something, with texts and methods that exist', () => {
    for (const [code, answer] of ANSWERS) {
        for (const open of [null, ...Object.keys(screens)]) {
            const shown = [];
            answer(makeApp(open, shown), [code, 1, 2, 3, 4]);
            assert.ok(shown.length > 0, code);
        }
    }
});

test('every error code the user server sends has an answer', (t) => {
    const server = new URL('../../../userserver/js/', import.meta.url);
    if (!existsSync(server)) return t.skip('userserver/ is not next to client/');
    const codes = new Set();
    for (const path of readdirSync(fileURLToPath(server), { recursive: true })) {
        if (!path.endsWith('.js')) continue;
        const code = readFileSync(new URL(path.replaceAll('\\', '/'), server), 'utf8').replace(/^\s*\/\/.*$/gm, '');
        for (const m of code.matchAll(/(?:UC_ERROR,\s*|\bsendError\(|\brefuse\()'(\w+)'/g)) codes.add(m[1]);
    }
    assert.ok(codes.size > 10);
    // CrazyGames logins: only the Godot client has them.
    for (const code of codes) if (code.startsWith('cg')) codes.delete(code);
    codes.delete('legacyname'); // userclientcallbacks.js onError logs in again
    codes.delete('noworldhandler'); // never reached: 'noserver' is sent first (playerhandler.js)
    assert.deepEqual([...codes].filter((code) => !ANSWERS.has(code)), []);
});
