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

test('what was on its way when the link dropped goes out on the next one, after the login', async (t) => {
    const { world } = makeWorld(t);
    const { userHandler } = world;
    const port = await freePort();
    const server = new WS.WebsocketServer({ protocol: 'http', ip: '127.0.0.1', port });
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
    link.onClose(() => {
        // (as a message still being compressed when the link goes down)
        userHandler.detach();
        link.send([UM.WU_SAVE_GUILDS, 'late']);
    });
    link.onConnectUser(function (conn) {
        this.send([UM.WU_CONNECT_WORLD]);
        userHandler.attach(conn, config);
    });
    link.connect('http://127.0.0.1:' + port);
    await until('the login', () => links[0]?.got.length >= 2);
    links[0].conn._connection.conn.close();
    await until('the second link', () => links.at(-1).got.some((m) => m[0] === UM.WU_SAVE_GUILDS));
    const types = links[1].got.map((m) => m[0]);
    assert.deepEqual(types.slice(0, 2), [UM.WU_CONNECT_WORLD, UM.WU_GAMESERVER_INFO]);
    assert.equal(links.length, 2);
});
