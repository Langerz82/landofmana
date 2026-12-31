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

// The link to the userserver over real sockets: dropped and back again.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import WS from '../../js/ws/ws.js';
import { makeWorld } from '../helpers/gameworld.js';
import { Types } from '../../js/core/common.js';

const UM = Types.UserMessages;

const freePort = () =>
    new Promise((resolve) => {
        const s = net.createServer().listen(0, '127.0.0.1', () => {
            const { port } = s.address();
            s.close(() => resolve(port));
        });
    });
async function until(what, condition) {
    for (let i = 0; i < 1000; i++) {
        if (condition()) return;
        await new Promise((r) => setTimeout(r, 10));
    }
    assert.fail('timed out waiting for: ' + what);
}

// The link, up, to a stand-in for the userserver: `links` has what each connection got.
async function connect(t, options) {
    const { world } = makeWorld(t);
    const { userServer } = world;
    const port = await freePort();
    const server = new WS.WebsocketServer({ protocol: 'http', ip: '127.0.0.1', port, ...options });
    const links = [];
    server.onConnect((conn) => {
        const link = { conn, got: [] };
        links.push(link);
        conn.listen((m) => link.got.push(m));
    });
    const config = {
        protocol: 'http', address: '127.0.0.1', port: 1342, world_name: 'World',
        nb_players_per_world: 10, user_password: 'x'.repeat(20), world_key: 'w1'
    };
    const link = new WS.userConnection(1, null, null);
    t.after(() => {
        link.disconnect();
        server._ioServer.close();
    });
    link.onClose(() => userServer.detach());
    link.onConnectUser(function (conn) {
        this.send([UM.WU_CONNECT_WORLD]);
        userServer.attach(conn, config);
    });
    link.connect('http://127.0.0.1:' + port);
    await until('the login', () => links[0]?.got.length >= 2);
    return { server, link, links, drop: () => links.at(-1).conn._connection.conn.close() };
}

test('what was on its way when the link dropped goes out on the next one, after the login', async (t) => {
    const { link, links, drop } = await connect(t);
    // (as a message still being compressed when the link goes down)
    link.onClose(() => link.send([UM.WU_SAVE_GUILDS, 'late']));
    drop();
    await until('the second link', () => links.at(-1).got.some((m) => m[0] === UM.WU_SAVE_GUILDS));
    const types = links[1].got.map((m) => m[0]);
    assert.deepEqual(types.slice(0, 2), [UM.WU_CONNECT_WORLD, UM.WU_GAMESERVER_INFO]);
    assert.equal(links.length, 2);
});

test('a message lost with the link is sent again, one that arrived is not handled twice', async (t) => {
    const { server, link, links, drop } = await connect(t, { confirm_messages: true });
    const gold = (n) => link.send([UM.WU_ADD_PLAYER_GOLD, 'Seller', n]);
    const got = () => links.flatMap(({ got }) => got.filter((m) => m[0] === UM.WU_ADD_PLAYER_GOLD).map((m) => m[2]));
    gold(1);
    await until('the first', () => got().length === 1);

    // 2 arrives, but the link drops before that is confirmed; 3 is lost on the way
    const confirm = server.confirm;
    let calls = 0;
    server.confirm = function (id, ack) {
        return ++calls === 1 && confirm.call(this, id, () => {});
    };
    gold(2);
    gold(3);
    await until('both', () => calls === 2);
    server.confirm = confirm;
    drop();
    gold(4);
    await until('the rest', () => got().includes(4));
    gold(5);
    await until('the last', () => got().includes(5));
    assert.deepEqual(got(), [1, 2, 3, 4, 5]);
    assert.equal(links.length, 2);
    await until('all confirmed', () => link._unconfirmed.size === 0);
    // a message that opens a link is never sent again
    assert.equal(links[1].got.filter((m) => m[0] === UM.WU_GAMESERVER_INFO).length, 1);
});

test('a userserver that confirms nothing is not sent anything twice', async (t) => {
    const { link, links, drop } = await connect(t);
    const got = () => links.flatMap(({ got }) => got.filter((m) => m[0] === UM.WU_ADD_PLAYER_GOLD).map((m) => m[2]));
    link.send([UM.WU_ADD_PLAYER_GOLD, 'Seller', 1]);
    await until('the first', () => got().length === 1);
    drop();
    await until('the second link', () => links.length === 2 && links[1].got.length >= 2);
    link.send([UM.WU_ADD_PLAYER_GOLD, 'Seller', 2]);
    await until('the second', () => got().includes(2));
    assert.deepEqual(got(), [1, 2]);
});
