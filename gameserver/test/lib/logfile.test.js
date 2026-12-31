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

// Log files that start a new one when they get big (shared/server/logfile.js), and
// what goes in them (shared/server/logging.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import LogFile from '../../shared/server/logfile.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function setup(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logfile-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'chat.log');
    const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
    return { dir, file, read, names: () => fs.readdirSync(dir).sort() };
}
const lines = (from, to) => Array.from({ length: to - from }, (_, i) => 'line ' + (from + i) + '\n');

test('a full log goes on in a new file, with no line lost or out of order', async (t) => {
    const { file, read, names } = setup(t);
    const log = new LogFile(file, { maxBytes: 300, keep: 50 });
    // all at once: most come while a new file is being started
    for (const line of lines(0, 200)) log.write(line);
    for (let i = 0; i < 100 && log.waiting; i++) await wait(10);
    await wait(50);
    const old = names().filter((n) => n !== 'chat.log').sort((a, b) => parseInt(b.split('.')[1]) - parseInt(a.split('.')[1]));
    assert.ok(old.length > 3);
    assert.equal([...old, 'chat.log'].map(read).join(''), lines(0, 200).join(''));
    for (const name of old) assert.ok(read(name).length < 320, name);
});

test('only the newest old files are kept', async (t) => {
    const { file, read, names } = setup(t);
    const log = new LogFile(file, { maxBytes: 100, keep: 2 });
    for (const line of lines(0, 200)) log.write(line);
    for (let i = 0; i < 100 && log.waiting; i++) await wait(10);
    await wait(50);
    assert.deepEqual(names(), ['chat.1.log', 'chat.2.log', 'chat.log']);
    assert.match(read('chat.log') || read('chat.1.log'), /line 199\n$/);
});

test('a log is added to after a restart, or starts anew with the last one kept', async (t) => {
    const { file, read, names } = setup(t);
    fs.writeFileSync(file, 'before\n');
    new LogFile(file).write('after\n');
    await wait(50);
    assert.equal(read('chat.log'), 'before\nafter\n');
    new LogFile(file, { fresh: true }).write('new\n');
    await wait(50);
    assert.deepEqual([read('chat.log'), read('chat.1.log'), names().length], ['new\n', 'before\nafter\n', 2]);
});

test('a log that can not be written is reported, and tried again later', async (t) => {
    const { dir, read } = setup(t);
    const errors = [];
    const log = new LogFile(path.join(dir, 'gone/chat.log'), { onError: (e) => errors.push(e.code) });
    log.write('lost\n');
    await wait(50);
    for (let i = 0; i < 10; i++) log.write('lost\n');
    await wait(50);
    assert.equal(errors.length, 1);
    fs.mkdirSync(path.join(dir, 'gone'));
    log.retryAt = 0;
    log.write('back\n');
    await wait(50);
    assert.equal(read('gone/chat.log'), 'back\n');
});

test('a full log that can not be renamed is gone on with', async (t) => {
    const { file, read } = setup(t);
    let errors = 0;
    t.mock.method(fs, 'renameSync', () => {
        throw Object.assign(new Error('locked'), { code: 'EBUSY' });
    });
    const log = new LogFile(file, { maxBytes: 100, keep: 1, onError: () => errors++ });
    for (const line of lines(0, 30)) log.write(line);
    for (let i = 0; i < 100 && log.waiting; i++) await wait(10);
    await wait(50);
    assert.equal(read('chat.log'), lines(0, 30).join(''));
    assert.ok(errors > 0 && errors < 5);
});

test('routine steps are only logged at level debug, and never a password', async (t) => {
    const { dir, file } = setup(t);
    const script = path.join(dir, 'run.mjs');
    const logging = new URL('../../shared/server/logging.js', import.meta.url).href;
    fs.writeFileSync(script, `
        import { teeConsoleToFile, setLogLevel, createLog } from ${JSON.stringify(logging)};
        teeConsoleToFile(${JSON.stringify(file)});
        const log = createLog();
        const all = (when) => {
            console.debug(when, 'debug', { hash: 'secret' });
            log.debug(when + ' log.debug');
            console.info(when, 'info');
            console.warn(when, 'warn');
            console.error(when, 'error');
        };
        all('start');
        setLogLevel('debug');
        all('debug');
        setLogLevel('info');
        all('info');
        setTimeout(() => process.exit(0), 100);
    `);
    const shown = execFileSync(process.execPath, [script], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    const logged = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    assert.deepEqual(logged, [
        'start info', 'start warn', 'start error',
        "debug debug { hash: '[REDACTED]' }", 'DEBUG: debug log.debug', 'debug info', 'debug warn', 'debug error',
        'info info', 'info warn', 'info error'
    ]);
    assert.ok(shown.includes('debug log.debug') && !shown.includes('start debug') && !shown.includes('secret'));
});
