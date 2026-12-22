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

// Builds and starts the gameserver from a loaded config: runtime settings,
// the player listener, the world, and the link to the userserver.

import fs from 'fs';
import crypto from 'crypto';
import WS from '../ws/ws.js';
import { isLoopback, warnIfNoTls } from '../../shared/server/tlswarning.js';
import { setMainConfig } from '../core/context.js';
import { setG_DEBUG, G_DEBUG, setG_MAX_LATENCY, G_MAX_LATENCY } from '../core/constants.js';
import { Types } from '../core/common.js';
import UserHandler from '../user/userhandler.js';
import WorldHandler from '../user/worldhandler.js';
import WorldServer from '../world/worldserver.js';
import GameLoop from '../core/gameloop.js';
import Scheduler, { TICK_MS as SCHEDULER_TICK_MS } from '../core/scheduler.js';
import { initClientData } from '../net/clientdata.js';
import { pingTimes } from '../net/linger.js';
import { State } from './lifecycle.js';
import protocol from '../net/protocol.js';

function applyRuntimeSettings(config) {
    // `"debug": 1` turns on the verbose per-packet/per-tick logging this
    // server otherwise keeps off. Applied after production overrides, so a
    // production_hosts file can win over config.json.
    setG_DEBUG(!!config.debug);
    console.info('G_DEBUG = ' + G_DEBUG + ' (config.debug = ' + config.debug + ')');

    // Movement latency slack (ms) for packets/movevalidator.js; defaults
    // to 100 when "max_latency" is missing or invalid.
    setG_MAX_LATENCY(config.max_latency);
    console.info('Max movement latency = ' + G_MAX_LATENCY + 'ms');

    setMainConfig(config);
}

function warnAboutTls(config) {
    warnIfNoTls(
        'The player listener (port ' + config.port + ')',
        config.protocol,
        !isLoopback(config.ip)
    );
    warnIfNoTls(
        'The link to the userserver (user_protocol)',
        config.user_protocol,
        !isLoopback(config.user_address)
    );
}

function connectToUserServer(server, world, config, lifecycle) {
    if (!server.userConn) {
        server.userConn = new WS.userConnection(99999, server.userConn, server);
        // "user_protocol" lets the internal link use a different protocol
        // from the one offered to players (defaults to config.protocol).
        const url =
            (config.user_protocol || config.protocol) +
            '://' +
            config.user_address +
            ':' +
            config.user_port;
        server.userConn.connect(url, {
            // Verify the userserver's certificate over https. "user_tls_ca":
            // a CA/self-signed cert to trust; "user_tls_insecure": true skips
            // verification (not recommended).
            rejectUnauthorized: config.user_tls_insecure !== true,
            ca: config.user_tls_ca ? fs.readFileSync(config.user_tls_ca) : undefined
        });
    }

    // Without the userserver nothing can be saved. A dropped link is given
    // worldReconnectMs to come back -- players stay in game, and their saves
    // wait in UserHandler's queue -- and then this server shuts down.
    let giveUpTimer = null;
    const giveUp = () => {
        console.error(
            '*** The userserver did not come back -- shutting down. Player progress ' +
                'since the last save cannot be saved. Restart this gameserver once the ' +
                'userserver is back. ***'
        );
        lifecycle.safeExit(1);
    };
    // 'io client disconnect' is our own disconnect() (shutdown, or a
    // rejected password in UserHandler.handleAuthFailed).
    server.userConn.onClose(function (reason) {
        world.userHandler.detach();
        if (reason === 'io client disconnect' || lifecycle.state === State.EXITING) return;
        console.error('*** Lost the connection to the userserver (' + reason + ') ***');
        if (lifecycle.state !== State.RUNNING || reason === 'io server disconnect') {
            giveUp();
            return;
        }
        console.error(
            'Trying to reconnect for up to ' + protocol.LIMITS.worldReconnectMs / 1000 + ' seconds.'
        );
        clearTimeout(giveUpTimer);
        giveUpTimer = setTimeout(giveUp, protocol.LIMITS.worldReconnectMs);
    });

    server.userConn.onConnectUser(function (conn) {
        console.info('onConnectUser - Connected');
        clearTimeout(giveUpTimer);
        this.send([Types.UserMessages.WU_CONNECT_WORLD]);
        world.userHandler.attach(conn, config);
    });
}

// A game client connected: send it the protocol version and a session hash.
function handlePlayerConnect(userHandler, config, conn) {
    conn.hash = crypto
        .createHash('sha1')
        .update(Date.now().toString() + Math.random().toString())
        .digest('hex');
    console.info('main - onConnect: hash=' + conn.hash);
    if (G_DEBUG) console.info(JSON.stringify(config));

    conn.sendUTF8(
        '1[' + Types.Messages.WC_VERSION + ',' + config.version + ',"' + conn.hash + '"]'
    );
    conn.worldHandler = new WorldHandler(userHandler, conn);
}

export function startGameServer(config, lifecycle) {
    console.isEnabled = true;
    applyRuntimeSettings(config);
    warnAboutTls(config);

    const server = new WS.WebsocketServer({ ...config, ...pingTimes(config) });
    // shared data + client maps pushed to the game clients (clientdata.js)
    initClientData(config);

    console.info('Initializing RRO2 GameServer - World ' + config.world_id);
    const world = new WorldServer('world', config.nb_players_per_world, server);

    world.name = config.world_name;

    // The link to the userserver: one handler for the life of the process,
    // attached to the connection once it is up (connectToUserServer). Set up
    // before the game loop starts, so every job can rely on it.
    const userHandler = new UserHandler(lifecycle, server, world);
    world.userHandler = userHandler;
    lifecycle.attach(server, world, userHandler);

    // The one game loop: one-shot timers first, then the world's jobs.
    const loop = new GameLoop();
    loop.every(SCHEDULER_TICK_MS, 'timers', (now) => Scheduler.tick(now));
    world.run(loop);
    loop.start();

    server.onStart(function (server) {
        console.info('server - onInit called.');
        connectToUserServer(server, world, config, lifecycle);
    });
    server.start();

    server.onConnect((conn) => handlePlayerConnect(userHandler, config, conn));
    // Called by UserHandler when a player enters; nothing to do here.
    server.enterWorld = function () {};
    server.onError(function () {
        console.error(Array.prototype.join.call(arguments, ', '));
    });
    // Player count per world, polled by the hosting status check.
    server.onRequestStatus(() => JSON.stringify([world.players.length]));

    return { server, world };
}
