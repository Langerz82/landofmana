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

import './common.js';
import './data/data.js';

import fs from 'fs';
import crypto from 'crypto';
import { teeConsoleToFile } from '../shared/server/logging.js';
import { setMainConfig } from './context.js';
import WS from './ws/ws.js';

import ProductionConfig from '../shared/server/productionconfig.js';
import { isLoopback, warnIfNoTls } from '../shared/server/tlswarning.js';
import UserHandler from './user/userhandler.js';
import WorldHandler from './user/worldhandler.js';

import WorldServer from './worldserver.js';
import { Types } from './common.js';
import readlineModule from 'readline';
import { fileURLToPath } from 'url';
import path from 'path';
import Scheduler from './scheduler.js';
import { initClientData } from './clientdata.js';
import { runCommand } from './console/commands.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const readline = readlineModule.createInterface({
    input: process.stdin,
    output: process.stdout
});

import {
    setG_DEBUG,
    G_DEBUG,
    setG_MAX_LATENCY,
    G_MAX_LATENCY
} from './constants.js';

let IS_EXITING = false;

let userHandler = null;

let server = null;
let world = null;

// Every console line is redacted and copied to console.log (see
// shared/server/logging.js).
teeConsoleToFile(path.join(__dirname, '../console.log'));

function main(config) {
    console.isEnabled = true;

    const production_config = new ProductionConfig(
        config,
        path.join(__dirname, '../production_hosts')
    );
    if (production_config.inProduction()) {
        Object.assign(config, production_config.getProductionSettings());
    }

    // G_DEBUG master switch: `"debug": 1` in config.json (or
    // config_local.json, or a production_hosts/*.js override merged in just
    // above) turns on the verbose per-packet/per-tick logging this server
    // otherwise keeps off; `0` (or the key being absent -- `config.debug` is
    // then `undefined`, and `!!undefined` is `false`) keeps it off. Done
    // after the production-settings merge so a production_hosts override can
    // still win over the plain config.json value, same as every other
    // setting merged above.
    setG_DEBUG(!!config.debug);
    console.info(
        'G_DEBUG = ' + G_DEBUG + ' (config.debug = ' + config.debug + ')'
    );

    // Movement latency slack (ms) for packets/movevalidator.js; defaults
    // to 100 when "max_latency" is missing or invalid.
    setG_MAX_LATENCY(config.max_latency);
    console.info('Max movement latency = ' + G_MAX_LATENCY + 'ms');

    const worldId = config.world_id;
    // SECURITY: "user_password" is the secret the gameserver uses to prove
    // itself to the userserver. The value in the repo's config.json is public,
    // so take the real one from the LOM_USER_PASSWORD environment variable
    // when set (or from a config_local.json, which is git-ignored), and warn
    // loudly while the public default is still in use. Both servers must use
    // the same value.
    if (process.env.LOM_USER_PASSWORD) {
        config.user_password = process.env.LOM_USER_PASSWORD;
    }
    if (!config.user_password || config.user_password === 'thisisatest') {
        console.warn(
            '*** WARNING: "user_password" is ' +
                (config.user_password ? 'still the public default "thisisatest"' : 'empty') +
                '. Set LOM_USER_PASSWORD (or user_password in config_local.json) ' +
                'to the same long random value on the userserver and every gameserver. ***'
        );
    }
    setMainConfig(config);

    warnIfNoTls('The player listener (port ' + config.port + ')', config.protocol, !isLoopback(config.ip));
    warnIfNoTls(
        'The link to the userserver (user_protocol)',
        config.user_protocol,
        !isLoopback(config.user_address)
    );

    server = new WS.WebsocketServer(config);
    // shared data + client maps pushed to the game clients (clientdata.js)
    initClientData(config);

    console.info('Initializing RRO2 GameServer - World ' + worldId);

    world = new WorldServer('world', config.nb_players_per_world, server);
    world.run();
    world.name = config.world_name;

    server.onStart(function (server) {
        console.info('server - onInit called.');
        if (!server.userConn) {
            server.userConn = new WS.userConnection(
                99999,
                server.userConn,
                server
            );
            // "user_protocol" lets the internal link to the userserver use a
            // different protocol from the one this server offers players
            // (defaults to config.protocol, as before).
            const connect =
                (config.user_protocol || config.protocol) +
                '://' +
                config.user_address +
                ':' +
                config.user_port;
            server.userConn.connect(connect, {
                // Verify the userserver's certificate when the link uses
                // https. "user_tls_ca": path to a CA/self-signed cert to trust;
                // "user_tls_insecure": true to skip verification (not
                // recommended).
                rejectUnauthorized: config.user_tls_insecure !== true,
                ca: config.user_tls_ca
                    ? fs.readFileSync(config.user_tls_ca)
                    : undefined
            });
        }

        // Without the userserver nothing more can be saved, so shut down.
        // 'io client disconnect' is our own disconnect() (shutdown, or a
        // rejected password in UserHandler.handleAuthFailed).
        server.userConn.onClose(function (reason) {
            if (reason === 'io client disconnect' || main._exiting) return;
            // Mid-shutdown (local quit) the pending save can no longer
            // finish, so stop now rather than waiting out closeServer()'s
            // 60s timeout.
            console.error(
                '*** Lost the connection to the userserver (' + reason + ') -- ' +
                    'shutting down. Player progress since the last save cannot be ' +
                    'saved. Restart this gameserver once the userserver is back. ***'
            );
            main.safe_exit(1);
        });

        server.userConn.onConnectUser(function (conn) {
            console.info('onConnectUser - Connected');
            this.send([Types.UserMessages.WU_CONNECT_WORLD]);

            console.info('server.enterWorld');
            userHandler = new UserHandler(main, server, world, conn);
            server.userHandler = userHandler;
            world.userHandler = userHandler;

            userHandler.sendWorldInfo(config);
        });
    });
    server.start();

    server.onConnect(function (conn) {
        const current_date = new Date().valueOf().toString();
        const random = Math.random().toString();
        const hash = crypto
            .createHash('sha1')
            .update(current_date + random)
            .digest('hex');
        conn.hash = hash;
        console.info('main - onConnect: hash=' + hash);

        if (G_DEBUG) console.info(JSON.stringify(config));
        console.info('version sent');
        console.info(Types.Messages.WC_VERSION);

        conn.sendUTF8(
            '1[' +
                Types.Messages.WC_VERSION +
                ',' +
                config.version +
                ',"' +
                conn.hash +
                '"]'
        );
        const wh = new WorldHandler(server, conn);

        conn.worldHandler = wh;
    });

    // Called by UserHandler when a player enters; nothing to do here.
    server.enterWorld = function () {};

    server.onError(function () {
        console.error(Array.prototype.join.call(arguments, ', '));
    });

    server.onRequestStatus(function () {
        return JSON.stringify(getWorldDistribution([world]));
    });

    process.on('uncaughtException', function (e) {
        // Display the full error stack, to aid debugging

        console.error('uncaughtException: ' + e.stack);
    });

    const signalHandler = function () {
        main.closeServer();
    };

    process.on('SIGINT', signalHandler);
    process.on('SIGTERM', signalHandler);
    process.on('SIGQUIT', signalHandler);
    process.on('SIGHUP', signalHandler);

    readline.on('SIGINT', function () {
        process.emit('SIGINT');
    });

    const cmdPrompt = function () {
        if (!readline) return;
        let consoleClosed = false;
        readline.on('close', () => (consoleClosed = true));
        readline.setPrompt('Command:');
        readline.on('line', function (line) {
            if (IS_EXITING) return;
            runCommand(line, {
                get world() {
                    return world;
                },
                closeServer: () => main.closeServer(),
                saveServer: () => main.saveServer()
            });
            if (!IS_EXITING && !consoleClosed) readline.prompt();
        });
        readline.prompt();
    };

    cmdPrompt();
}

function getWorldDistribution(worlds) {
    const distribution = [];

    Object.values(worlds || {}).forEach(function (world) {
        distribution.push(world.players.length);
    });
    return distribution;
}

function getConfigFile(path, callback) {
    fs.readFile(path, 'utf8', function (err, json_string) {
        if (err) {
            callback(null);
        } else {
            try {
                callback(JSON.parse(json_string));
            } catch (parseErr) {
                console.error(
                    'Failed to parse config file "' +
                        path +
                        '": ' +
                        parseErr.message
                );
                process.exit(1);
            }
        }
    });
}

const defaultConfigPath = './config.json';
let customConfigPath = './config_local.json';

process.argv.forEach(function (val, index, array) {
    if (index === 2) {
        customConfigPath = val;
    }
});

main.checkSaved = function () {
    console.info('Main - checkSaved!');
    const poll = function () {
        if (world.isSaved()) {
            main.safe_exit();
            return;
        }
        Scheduler.schedule(poll, 500);
    };
    Scheduler.schedule(poll, 500);
};

main.safe_exit = function (code) {
    // Reached from UW_WORLD_CLOSE, the end of closeServer(), or losing the
    // userserver; whichever comes first wins.
    if (main._exiting) return;
    main._exiting = true;
    IS_EXITING = true;
    // Gracefully tell the userserver we're going away. Without this, the
    // gameserver's outgoing socket.io-client connection (server.userConn)
    // is just abandoned when the process dies, so the userserver only
    // notices via its ping-timeout instead of its immediate 'disconnect'
    // handler (see userserver/js/main.js server.onDisconnect), which is
    // what actually cleans up its worldHandlers list.
    if (server.userConn) {
        server.userConn.disconnect();
    }
    server.close();
    // Give the disconnect packet a moment to actually flush over the
    // socket before the process dies; process.exit() is immediate and can
    // otherwise cut off the pending write.
    Scheduler.schedule(function () {
        process.exit(code || 0);
    }, 200);
};

main.saveServer = function () {
    console.info('Main - saveServer!');
    if (world && userHandler) {
        world.userHandler = userHandler;
        world.save();
        return true;
    }
    console.warn('Main - saveServer: user server not connected, nothing saved.');
    return false;
};

main.closeServer = function () {
    // A second signal, or the userserver's UW_WORLD_CLOSE arriving while a
    // local shutdown is already saving, must not start another one.
    if (IS_EXITING) {
        console.info('Main - closeServer: already shutting down, please wait...');
        return;
    }
    console.info('Main - closeServer!');
    IS_EXITING = true;
    setTimeout(function () {
        console.error('Main - closeServer: saving did not finish in 60s -- forcing exit.');
        process.exit(1);
    }, 60 * 1000).unref();
    const saving = main.saveServer();
    readline.close();
    if (!saving) process.exit(1);
    main.checkSaved();
};

getConfigFile(defaultConfigPath, function (defaultConfig) {
    getConfigFile(customConfigPath, function (localConfig) {
        if (localConfig) {
            main(localConfig);
        } else if (defaultConfig) {
            main(defaultConfig);
        } else {
            console.error(
                'Server cannot start without any configuration file.'
            );
            process.exit(1);
        }
    });
});
