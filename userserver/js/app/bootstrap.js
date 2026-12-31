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

// Builds and starts the userserver from a loaded config: the two listeners
// (players and gameservers), the database, and the jobs that run on it.

import { fileURLToPath } from 'url';
import { setMainConfig, setDatabase, DBLogic } from '../core/context.js';
import { inBackground } from '../core/background.js';
import { isLoopback, warnIfNoTls } from '../../shared/server/tlswarning.js';
import ws from '../ws/ws.js';
import DatabaseSelector from '../database/databaseselector.js';
import DatabaseLogic from '../database/databaselogic.js';
import { openFailedSaves } from '../database/failedsaves.js';
import SaveLog from '../database/savelog.js';
import Leaderboard from '../world/leaderboard.js';
import { sendRenameEmails } from '../services/renamenotices.js';
import { startGemShop } from '../services/gemshop.js';
import { attachPlayerListener, attachWorldListener } from './connections.js';
import { shopRoutes } from './shoproutes.js';

// In the userserver folder, next to console.log.
const logFile = (name) => fileURLToPath(new URL('../../' + name, import.meta.url));

function warnAboutTls(config) {
    warnIfNoTls('The player listener (port ' + config.port + ')', config.protocol, !isLoopback(config.ip));
    const ips = config.world_allowed_ips;
    warnIfNoTls(
        'The gameserver listener (world_port)',
        config.world_protocol,
        ips.length === 0 || ips.some((ip) => !isLoopback(ip))
    );
}

// SECURITY: gameservers connect on their own listener instead of the
// public one players use. It binds to the same address as the public
// listener (config.ip), so access is meant to be restricted at the
// firewall: allow "world_port" only from the gameserver's IP. The public
// listener (config.ip:config.port) refuses gameserver traffic.
//   world_port         (default config.port + 1)
//   world_allowed_ips  array of gameserver IPs allowed to connect, e.g.
//                      ["127.0.0.1"]; missing/empty = any address
//                      (a warning is logged). A second layer behind the
//                      firewall, not a replacement for it.
//   world_protocol (default config.protocol; "https" reuses https_cert/key)
function createWorldListener(config) {
    const listenConfig = Object.assign({}, config, {
        protocol: config.world_protocol,
        port: config.world_port,
        max_http_buffer_size: 16 * 1024 * 1024,
        allowed_ips: config.world_allowed_ips,
        max_connections_per_ip: 0, // (one machine may run many worlds)
        trusted_proxies: [], // (gameservers connect directly)
        confirm_messages: true // (a save or a sale's gold must not get lost)
    });
    const worldServer = new ws.WebsocketServer(listenConfig);
    const ips = config.world_allowed_ips;
    if (ips.length > 0) {
        console.info('Gameserver listener allows: ' + ips.join(', '));
    } else {
        console.warn(
            'WARNING: "world_allowed_ips" is not set -- any address can reach the ' +
                'gameserver listener on port ' + listenConfig.port +
                '. Restrict it in config.json and/or the firewall.'
        );
    }
    console.info(
        'Gameserver listener on ' + listenConfig.ip + ':' + listenConfig.port +
            ' (' + listenConfig.protocol + ')'
    );
    return worldServer;
}

// Connects to the database and waits for the startup data migrations. If
// either fails the saved data can't be trusted, so the server stops: a loud
// crash at startup beats silently refusing every connection.
async function connectDatabase(config) {
    try {
        const DatabaseHandler = await DatabaseSelector(config);
        openFailedSaves(
            new SaveLog(logFile('failed_saves.log')),
            DatabaseHandler.saveLog(logFile('failed_saves_redis.log'), config)
        );
        setDatabase(new DatabaseLogic(new DatabaseHandler(config)));
        console.info('Running startup data migrations (ending with the readable storage format)...');
        await DBLogic.migrationReady;
        console.info('Startup data migrations complete -- now accepting gameservers.');
    } catch (err) {
        console.error('Database handler initialization / startup migration failed:', err);
        process.exit(1);
    }
}

export async function startUserServer(config, lifecycle) {
    console.isEnabled = true;
    setMainConfig(config);
    warnAboutTls(config);

    const server = new ws.WebsocketServer(config);
    // Players are answered from the start, also while the data is still being
    // migrated: no gameserver can be online yet, so they are told 'noserver'
    // and disconnected.
    attachPlayerListener(server, config, lifecycle);
    // (closed until startGemShop(), below)
    server.onHttpRequest(shopRoutes(lifecycle));

    console.info('Initializing RRO2 UserServer');
    await connectDatabase(config);

    // Player rankings: rebuilt every few minutes and pushed to the gameservers.
    Leaderboard.start();
    // E-mail the new username to accounts renamed by the startup name
    // cleanup (database/redis/migrations/names.js sanitizeNames).
    inBackground(sendRenameEmails(), 'sendRenameEmails');
    inBackground(startGemShop(), 'startGemShop');

    // The gameserver port only opens now, with the data migrated: a gameserver
    // keeps retrying a closed port, but would wait forever on an open one that
    // doesn't answer, and shuts down if it is disconnected.
    const worldServer = createWorldListener(config);
    attachWorldListener(worldServer, config);

    // Socket.io events
    server._ioServer.on('connection', () => {
        console.log('connected');
    });

    return { server, worldServer };
}
