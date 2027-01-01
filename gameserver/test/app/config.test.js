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
import protocol from '../../js/net/protocol.js';
import UserMessages from '../../js/user/usermessage.js';
import { loadProductionSettings } from '../../shared/server/productionconfig.js';

const VALID = {
    address: '127.0.0.1', port: 1342, user_address: '127.0.0.1', user_port: 1341, user_password: 'x'.repeat(32),
    world_id: 1, world_name: 'Test', world_key: 'test1'
};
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
    write('config.json', { ...VALID, ip: '0.0.0.0' });
    write('config_local.json', { ...VALID, port: 2000 });
    const config = loadConfig();
    assert.equal(config.port, 2000);
    assert.equal(config.ip, undefined);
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

test('a world the userserver would turn away does not start, and says why', () => {
    for (const [name, value] of [
        ['world_name', 'A name of 17 char'], ['world_name', 'x'], ['world_name', undefined], ['world_key', 'x'],
        ['address', 'my.io'], ['user_password', '9 letters'], ['port', 443]
    ]) {
        console.error.mock.resetCalls();
        write('config.json', { ...VALID, [name]: value });
        assert.throws(() => loadConfig(), /exit 1/, name);
        const said = console.error.mock.calls.map((c) => c.arguments[0]).join('\n');
        assert.match(said, new RegExp('config\\.json": ' + name + ': '));
        if (name === 'user_password') assert.ok(!said.includes(value));
    }
});

test('what it accepts is what the userserver accepts', () => {
    const { LIMITS } = protocol;
    const longest = {
        ...VALID, world_name: 'n'.repeat(LIMITS.worldNameLenMax), world_key: 'k'.repeat(LIMITS.worldKeyLenMax),
        address: 'a'.repeat(LIMITS.serverAddressLenMax), user_password: 'p'.repeat(LIMITS.userServerPasswordLenMax),
        port: LIMITS.serverPortMax, nb_players_per_world: LIMITS.worldUsersCountMax
    };
    const shortest = {
        ...VALID, world_name: 'nn', world_key: 'kk', address: '1.1.1.1', user_password: 'p'.repeat(10),
        port: LIMITS.serverPortMin, nb_players_per_world: LIMITS.worldUsersCountMin
    };
    for (const settings of [VALID, longest, shortest]) {
        write('config.json', settings);
        assert.equal(protocol.check(new UserMessages.ServerInfo(loadConfig(), 0).serialize()).reason, '');
    }
});

test('a mistyped optional setting warns, and its default is used', () => {
    write('config.json', { ...VALID, nb_players_per_world: 'lots', max_latency: -5, disconnect_linger_seconds: null });
    const config = loadConfig();
    assert.deepEqual([config.nb_players_per_world, config.max_latency, config.disconnect_linger_seconds], [100, 100, 10]);
    assert.ok(console.warn.mock.calls.some((c) => /nb_players_per_world.*using 100/.test(c.arguments[0])));
});

test('what the file leaves out gets its default, and what it says is kept', () => {
    write('config.json', { ...VALID, protocol: 'https', idle_timeout_minutes: 0, max_latency: '250', made_up: [1] });
    const config = loadConfig();
    assert.deepEqual(
        [config.auction_max_listings_per_player, config.start_map, config.client_data.shared_dir, config.user_protocol, config.debug],
        [20, 0, 'shared', 'https', 0]
    );
    assert.deepEqual([config.idle_timeout_minutes, config.max_latency, config.made_up], [0, 250, [1]]);
    assert.equal(config.ip, undefined);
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

test('a production_hosts file is used, and a broken one is not passed over', () => {
    const hosts = path.join(dir, 'production_hosts');
    const settings = (production) => loadProductionSettings({ production }, hosts);
    assert.equal(settings('live'), null); // no folder
    assert.equal(console.warn.mock.callCount(), 0);

    fs.mkdirSync(hosts);
    write('package.json', { type: 'module' });
    write('production_hosts/live.js', 'export const isActive = () => true; export const port = 9999;');
    write('production_hosts/off.js', 'export const isActive = () => false; export const port = 9999;');
    write('production_hosts/broken.js', 'export const port = 9999 }');
    write('production_hosts/empty.js', 'export const port = 9999;');
    assert.equal(settings('live').port, 9999);
    assert.equal(settings('off'), null);
    assert.equal(settings(undefined), null);
    assert.equal(console.warn.mock.callCount(), 0);
    assert.equal(settings('typo'), null);
    assert.match(console.warn.mock.calls[0].arguments[0], /typo/);
    for (const name of ['broken', 'empty']) assert.throws(() => settings(name), new RegExp(name + '\\.js'));
    assert.throws(() => settings('../live'), /not a valid name/);
});
