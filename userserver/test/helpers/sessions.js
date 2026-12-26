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

// Whole client and gameserver sessions against an in-memory database, driven by
// the packets they send: used by the tests of logins, accounts and worlds.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import CryptoJS from 'crypto-js';
import { Types } from '../../js/core/common.js';
import { setDatabase, setMainConfig, worldHandlers, removeWorldHandler, users } from '../../js/core/context.js';
import { withDefaults } from '../../js/app/config.js';
import DatabaseLogic from '../../js/database/databaselogic.js';
import { attachPlayerListener } from '../../js/app/connections.js';
import WorldHandler from '../../js/world/worldhandler.js';
import { clearReservation } from '../../js/world/reservations.js';
import { memoryDb } from './memorydb.js';

export const UM = Types.UserMessages;
export const PASSWORD = 'x'.repeat(20);
export const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');

export async function until(what, condition) {
    for (let i = 0; i < 400; i++) {
        if (condition()) return;
        await new Promise((r) => setTimeout(r, 5));
    }
    assert.fail('timed out waiting for: ' + what);
}
export const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));

let nextIp = 1;
export function setup(t) {
    for (const level of ['log', 'info', 'warn', 'error']) t.mock.method(console, level, () => {});
    setMainConfig(withDefaults({ version: 1, user_password: PASSWORD, max_accounts_per_ip_per_hour: 5 }));
    const db = memoryDb();
    setDatabase(new DatabaseLogic(db));
    let connect;
    attachPlayerListener(
        { onConnect: (f) => (connect = f), onDisconnect() {}, onError() {}, onRequestStatus() {} },
        { version: 1 },
        { isRunning: true }
    );
    const names = [];
    t.after(() => {
        for (const wh of worldHandlers.slice()) removeWorldHandler(wh);
        users.clear();
        for (const name of names) clearReservation(name);
    });

    const addAccount = async (name, fields = {}) => {
        names.push(name);
        db.ops.setAdd('usernames', null, name);
        db.ops.setFields('user', name, {
            username: name, hash: await bcrypt.hash(sha1(name + 'pw'), 4), salt: '', gems: 100,
            players: '["Hero"]', ipAddresses: '[]', bank: '[]', bank_gold: 0, ...fields
        });
        db.ops.setAdd('playerNames', null, 'Hero');
        db.ops.setFields('player', 'Hero', { name: 'Hero', gold_0: 5, inventory: '[]', equipment: '[]' });
    };
    const addWorld = (key, port = 1342) => {
        const sent = [];
        const conn = { listen(f) { this.deliver = f; }, send: (m) => sent.push(m), disconnect: () => sent.push('disconnect') };
        const wh = new WorldHandler(conn);
        conn.deliver([UM.WU_GAMESERVER_INFO, 'World', 0, 100, '127.0.0.1', port, PASSWORD, key]);
        return { wh, sent, deliver: (m) => conn.deliver(m), loads: () => sent.filter((m) => m[0] === UM.UW_LOAD_PLAYER_DATA) };
    };
    const connectClient = (ip = '10.0.0.' + nextIp++, greet = true) => {
        const conn = {
            sent: [], isClosed: false, _connection: { remoteAddress: ip },
            listen(f) { this.deliver = f; },
            onClose(f) { this.closeHandler = f; },
            send(m) { this.sent.push(m); },
            sendUTF8() {},
            close() { this.closing = true; }
        };
        connect(conn);
        if (greet) conn.deliver([UM.CU_CONNECT_USER]);
        conn.hangUp = () => {
            conn.isClosed = true;
            conn.closeHandler(conn);
        };
        conn.errors = () => conn.sent.filter((m) => m[0] === UM.UC_ERROR).map((m) => m[1]);
        conn.password = (name, pw = 'pw') =>
            Buffer.from(
                CryptoJS.AES.encrypt(JSON.stringify(sha1(name + pw)), conn.hash).toString()
            ).toString('base64');
        // UC_ERROR messages whole: [code, ...details]
        conn.answers = () => conn.sent.filter((m) => m[0] === UM.UC_ERROR).map((m) => m.slice(1));
        conn.loggedIn = () => conn.sent.some((m) => m[0] === UM.UC_PLAYER_SUM);
        return conn;
    };
    const login = async (name, pw) => {
        const c = connectClient();
        c.deliver([UM.CU_LOGIN_USER, name, c.password(name, pw)]);
        await until(name + ' answered', () => c.loggedIn() || c.errors().length > 0);
        return c;
    };
    return { db, addAccount, addWorld, connectClient, login };
}
