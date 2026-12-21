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

const VALID = { port: 1342, user_address: '127.0.0.1', user_port: 1341, world_id: 1, user_password: 'x'.repeat(32) };
let dir, cwd;

beforeEach((t) => {
    cwd = process.cwd();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-config-'));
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
    fs.rmSync(dir, { recursive: true, force: true });
});

const write = (name, value) =>
    fs.writeFileSync(name, typeof value === 'string' ? value : JSON.stringify(value));

test('config_local.json wins over config.json, and is not merged with it', () => {
    write('config.json', { ...VALID, world_name: 'default' });
    write('config_local.json', { ...VALID, port: 2000 });
    const config = loadConfig();
    assert.equal(config.port, 2000);
    assert.equal(config.world_name, undefined);
});

test('a file named on the command line is used instead', () => {
    write('config.json', VALID);
    write('mine.json', { ...VALID, port: 3000 });
    assert.equal(loadConfig('mine.json').port, 3000);
});

test('without a local file, config.json is used', () => {
    write('config.json', VALID);
    assert.equal(loadConfig().port, 1342);
});

test('no config file at all stops the server', () => {
    assert.throws(() => loadConfig(), /exit 1/);
});

test('invalid JSON stops the server, naming the file', () => {
    write('config.json', '{oops');
    assert.throws(() => loadConfig(), /exit 1/);
    assert.match(console.error.mock.calls[0].arguments[0], /config\.json/);
});

test('a missing or mistyped required setting stops the server', () => {
    const { port, ...noPort } = VALID;
    void port;
    write('config.json', noPort);
    assert.throws(() => loadConfig(), /exit 1/);
    write('config.json', { ...VALID, user_port: 'abc' });
    assert.throws(() => loadConfig(), /exit 1/);
});

test('a mistyped optional setting only warns', () => {
    write('config.json', { ...VALID, nb_players_per_world: 'lots' });
    assert.equal(loadConfig().nb_players_per_world, 'lots');
    assert.ok(console.warn.mock.calls.some((c) => /nb_players_per_world/.test(c.arguments[0])));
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
