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

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { loadConfig } from '../../js/app/config.js';

const VALID = { port: 1340, user_password: 'x'.repeat(32) };
let dir, cwd;

beforeEach((t) => {
    cwd = process.cwd();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'us-config-'));
    process.chdir(dir);
    // process.exit stops the test instead of the process.
    t.mock.method(process, 'exit', (code) => {
        throw new Error('exit ' + code);
    });
    for (const level of ['info', 'warn', 'error']) t.mock.method(console, level, () => {});
    delete process.env.LOM_USER_PASSWORD;
});

afterEach(() => {
    process.chdir(cwd);
    delete process.env.LOM_USER_PASSWORD;
    fs.rmSync(dir, { recursive: true, force: true });
});

const write = (name, value) =>
    fs.writeFileSync(name, typeof value === 'string' ? value : JSON.stringify(value));

test('config_local.json is used instead of config.json, not merged with it', () => {
    write('config.json', { ...VALID, server_name: 'default' });
    write('config_local.json', { ...VALID, port: 2000 });
    const config = loadConfig();
    assert.equal(config.port, 2000);
    assert.equal(config.server_name, undefined);
});

test('a file named on the command line is used', () => {
    write('config.json', VALID);
    write('mine.json', { ...VALID, port: 3000 });
    assert.equal(loadConfig('mine.json').port, 3000);
});

test('no config file at all stops the server', () => {
    assert.throws(() => loadConfig(), /exit 1/);
});

test('invalid JSON stops the server, naming the file', () => {
    write('config.json', '{oops');
    assert.throws(() => loadConfig(), /exit 1/);
    assert.match(console.error.mock.calls[0].arguments[0], /config\.json/);
});

test('LOM_USER_PASSWORD replaces user_password', () => {
    write('config.json', VALID);
    process.env.LOM_USER_PASSWORD = 'from-the-environment';
    assert.equal(loadConfig().user_password, 'from-the-environment');
});

test('the public default password is warned about', () => {
    write('config.json', { ...VALID, user_password: 'thisisatest' });
    loadConfig();
    assert.ok(console.warn.mock.calls.some((c) => /public default/.test(c.arguments[0])));
});
