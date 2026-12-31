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
    assert.equal(config.server_name, 'Land of Mana');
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
    write('config.json', { ...VALID, user_password: 'thisisatest', world_allowed_ips: ['127.0.0.1'] });
    loadConfig();
    assert.ok(console.warn.mock.calls.some((c) => /public default/.test(c.arguments[0])));
});

test('a missing or mistyped port stops the server', () => {
    write('config.json', { user_password: VALID.user_password });
    assert.throws(() => loadConfig(), /exit 1/);
    write('config.json', { ...VALID, port: 'abc' });
    assert.throws(() => loadConfig(), /exit 1/);
    assert.match(console.error.mock.calls[0].arguments[0], /port/);
});

test('a mistyped optional setting warns, and its default is used', () => {
    write('config.json', { ...VALID, max_password_attempts: 'few', invites_per_hour: 0, leaderboard_file_top: 'all' });
    const config = loadConfig();
    assert.deepEqual([config.max_password_attempts, config.invites_per_hour, config.leaderboard_file_top], [3, 5, 100]);
    assert.equal(console.warn.mock.callCount(), 3);
});

test('what the file leaves out gets its default, and what it says is kept', () => {
    write('config.json', { ...VALID, protocol: 'https', max_username_attempts: 0, invite_expire_days: 2.9, smtp_port: '465', smtp_secure: true });
    const config = loadConfig();
    assert.deepEqual([config.world_port, config.world_protocol, config.world_allowed_ips], [1341, 'https', []]);
    assert.deepEqual([config.max_username_attempts, config.invite_expire_days, config.smtp_port, config.smtp_secure], [0, 2, 465, true]);
    assert.deepEqual([config.max_accounts_per_ip_per_hour, config.password_reset_expiry_hours, config.invite_reward_gems], [5, 24, 1000]);
    assert.equal(console.warn.mock.callCount(), 0);
});

test('the config.json in the repository is accepted as it is', () => {
    const repo = JSON.parse(fs.readFileSync(new URL('../../config.json', import.meta.url), 'utf8'));
    write('config.json', { ...repo, user_password: VALID.user_password });
    const config = loadConfig();
    for (const [name, value] of Object.entries(repo))
        if (name !== 'user_password') assert.deepEqual(config[name], value, name);
    assert.equal(console.warn.mock.callCount(), 0);
});

test('the PayPal secret can come from the environment, and the mode is one of two', (t) => {
    t.after(() => delete process.env.LOM_PAYPAL_CLIENT_SECRET);
    write('config.json', { ...VALID, paypal_client_secret: 'file', paypal_mode: 'production' });
    process.env.LOM_PAYPAL_CLIENT_SECRET = 'from-the-environment';
    const config = loadConfig();
    assert.equal(config.paypal_client_secret, 'from-the-environment');
    assert.equal(config.paypal_mode, 'sandbox');
    assert.ok(console.warn.mock.calls.some((c) => /paypal_mode/.test(c.arguments[0])));
});

test('the public default password stops the server where other machines can connect', () => {
    const LOCAL = ['127.0.0.1'];
    for (const [settings, starts] of [
        [{ world_allowed_ips: LOCAL }, true],
        [{ ip: '127.0.0.1' }, true],
        [{ ip: '0.0.0.0', world_allowed_ips: LOCAL }, true],
        [{}, false],
        [{ ip: '0.0.0.0' }, false],
        [{ world_allowed_ips: [...LOCAL, '203.0.113.7'] }, false]
    ]) {
        for (const user_password of ['thisisatest', '', undefined]) {
            write('config.json', { ...VALID, ...settings, user_password });
            if (starts) assert.equal(loadConfig().port, 1340);
            else assert.throws(() => loadConfig(), /exit 1/, JSON.stringify(settings));
        }
        write('config.json', { ...VALID, ...settings });
        assert.equal(loadConfig().port, 1340);
    }
});

test('the config.json in the repository starts as it is, for trying the game out', () => {
    write('config.json', fs.readFileSync(new URL('../../config.json', import.meta.url), 'utf8'));
    assert.equal(loadConfig().port, 1340);
});
