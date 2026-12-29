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
import { anything } from '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: ChatHandler } = await import('../../js/chathandler/chathandler.js');
const { levelRatio } = await import('../../js/dialog/statdialog.js');
const { default: Types } = await import('../../shared/js/gametypes.js');

// A chat handler whose lines and sent chat are kept.
function chat() {
    const lines = [];
    const sent = [];
    const game = { player: { name: 'Me' }, client: { sendChat: (text) => void sent.push(text) } };
    setGame(game);
    const handler = new ChatHandler(anything());
    handler.addLine = (text) => void lines.push(text);
    return { handler, lines, sent, game };
}

test('a whisper is sent to the server as typed', () => {
    const { handler, sent } = chat();
    // false: gameui.js say() then sends the message itself, unchanged
    assert.equal(handler.processSendMessage('/w Bob my secret'), false);
    assert.deepEqual(sent, []);
});

test('every word of a /// message is shown', () => {
    const { handler, lines } = chat();
    assert.equal(handler.processReceiveMessage(1, '/// Bob: one two three'), true);
    assert.deepEqual(lines, ['Bob: one two three']);
});

test('/autopotion sets the percentage and says so', () => {
    const { handler, lines, game } = chat();
    handler.processSendMessage('/autopotion 40');
    assert.equal(game.useAutoPotion, 40);
    handler.processSendMessage('/autopotion off');
    assert.equal(game.useAutoPotion, 0);
    assert.deepEqual(lines, ['Auto potion at 40% health.', 'Auto potion off.']);
});

test('the last level counts as complete', () => {
    const table = Types.expForLevel;
    assert.equal(levelRatio(table[table.length - 1] + 10, table.length, table), 1);
    assert.equal(levelRatio(0, 1, table), 0);
    assert.equal(levelRatio((table[0] + table[1]) / 2, 1, table), 0.5);
});

test('coloured chat and unknown commands are sent to the server as typed', () => {
    const { handler, sent } = chat();
    for (const text of ['// hello', '/// hello', '/typo hello']) assert.equal(handler.processSendMessage(text), false);
    assert.deepEqual(sent, []);
});

test("a line made up to look like the server's is shown as normal chat", () => {
    const { handler } = chat();
    for (const text of ['/1 [SERVER] hello', '/rn hello']) assert.equal(handler.processReceiveMessage(1, text), false);
});

test('a party command needs a name', () => {
    const { handler, lines, game } = chat();
    const calls = [];
    for (const name of ['sendPartyInvite', 'sendPartyKick', 'sendPartyLeader'])
        game.client[name] = (player) => void calls.push([name, player]);
    for (const command of ['/invite', '/kick ', '/leader', '/invite  Bob', '/kick Bob']) handler.processSendMessage(command);
    assert.deepEqual(calls, [['sendPartyInvite', 'Bob'], ['sendPartyKick', 'Bob']]);
    assert.deepEqual(lines, ['Usage: /invite <player>', 'Usage: /kick <player>', 'Usage: /leader <player>']);
});
