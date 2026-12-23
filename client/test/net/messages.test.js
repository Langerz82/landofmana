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
import { anything, sockets } from '../helpers/browser.js';

await import('../../js/home.js');
const { setApp, setGame } = await import('../../js/context.js');
const { default: Types } = await import('../../shared/js/gametypes.js');
const { default: lang } = await import('../../js/data/langdata.js');
const { default: GameClient } = await import('../../js/gameclient/gameclient.js');
const { default: GAME_MESSAGES } = await import('../../js/gameclient/gamemessages.js');
const { default: UserClient } = await import('../../js/userclient/userclient.js');
const { default: USER_MESSAGES } = await import('../../js/userclient/usermessages.js');

setApp(anything());

// Types the servers never send.
const NOT_SENT = ['WC_COLOR_TINT', 'WC_LIST', 'WC_LOG'];

// Calls every handler in a table with stand-ins for the client, and returns
// the methods that were called on them.
function calledMethods(table) {
    const calls = [];
    const recorder = (name) =>
        new Proxy({}, {
            get: (_, key) => (key === 'callbacks' ? recorder('callbacks') : () => void calls.push([name, key]))
        });
    setGame({ leaderboardHandler: recorder('leaderboardHandler') });
    for (const [type, handler] of table) {
        if (type === Types.Messages.WC_CLIENTDATA) continue; // clientdata.js's own function
        const before = calls.length;
        handler(recorder('client'), []);
        assert.equal(calls.length, before + 1, 'message type ' + type + ' calls one method');
    }
    return calls;
}

test('every message type a server sends has a handler', () => {
    const missing = (types, prefix, table) =>
        Object.keys(types).filter((name) => name.startsWith(prefix) && !NOT_SENT.includes(name) && !table.has(types[name]));
    assert.deepEqual(missing(Types.Messages, 'WC_', GAME_MESSAGES), []);
    assert.deepEqual(missing(Types.UserMessages, 'UC_', USER_MESSAGES), []);
    for (const table of [GAME_MESSAGES, USER_MESSAGES])
        for (const type of table.keys()) assert.equal(typeof type, 'number', 'a type in the table does not exist');
});

test('every handler calls a method that exists', () => {
    const client = new GameClient();
    for (const [object, method] of calledMethods(GAME_MESSAGES)) {
        if (object === 'leaderboardHandler') continue;
        const target = object === 'callbacks' ? client.callbacks : client;
        assert.equal(typeof target[method], 'function', object + '.' + method);
    }
    for (const [, method] of calledMethods(USER_MESSAGES))
        assert.equal(typeof UserClient.prototype[method], 'function', 'UserClient.' + method);
});

test('the game client logs in once connected', () => {
    const client = new GameClient();
    client.connect('http://localhost/', 'Bob', 'hash');
    const socket = sockets.at(-1);
    assert.equal(socket.url, 'http://localhost/');
    socket.receive('connect');
    const sent = socket.sent.map((text) => JSON.parse(text.slice(1)));
    assert.deepEqual(sent.map((m) => m[0]), [
        Types.Messages.CW_CLIENTDATA,
        Types.Messages.CW_LOGIN_PLAYER,
        Types.Messages.BI_SYNCTIME
    ]);
    assert.deepEqual(sent[1].slice(1), ['Bob', 'hash']);
});

test('the reason the game server gives for closing is still shown afterwards', () => {
    const client = new GameClient();
    client.connect('http://localhost/', 'Bob', 'hash');
    const socket = sockets.at(-1);
    const shown = [];
    client.showError = (message) => shown.push(message);
    socket.receive('message', '1' + JSON.stringify([Types.Messages.WC_ERROR, 'USER_BANNED']));
    socket.receive('disconnect', 'io server disconnect');
    assert.deepEqual(new Set(shown), new Set([lang.data['USER_BANNED']]));
});

test('every error app.js has a message for reaches it', () => {
    // app.js's info_callback turns the user server's error codes into messages.
    const source = readFileSync(new URL('../../js/app/app.js', import.meta.url), 'utf8');
    const start = source.indexOf('this.info_callback = function');
    const codes = [...source.slice(start).matchAll(/^ {16}case '(\w+)':/gm)].map((m) => m[1]);
    assert.ok(codes.length > 20);
    const reached = [];
    setApp(Object.assign(anything(), { info_callback: (data) => reached.push(data[0]) }));
    const client = new UserClient({ protocol: 'http', host: 'localhost', port: 1 }, 'world');
    for (const code of codes) client.onError([code]);
    assert.deepEqual(codes.filter((code) => !reached.includes(code)), []);
});
