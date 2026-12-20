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

import { GameTypes } from './common.js';

import fs from 'fs';
import crypto from 'crypto';
import { teeConsoleToFile } from '../shared/server/logging.js';
import {
    setMainConfig,
    DBLogic,
    setDatabase,
    worldHandlers,
    removeWorldHandler,
    users
} from './context.js';
import Metrics from './metrics.js';
import ProductionConfig from '../shared/server/productionconfig.js';
import { isLoopback, warnIfNoTls } from '../shared/server/tlswarning.js';
import User from './user/user.js';
import WorldHandler from './worldhandler.js';
import Leaderboard from './leaderboard.js';
import { sendRenameEmails } from './renamenotices.js';
import { funnelVisit } from './funnel.js';
//import Utils from './utils.js';
import DatabaseLogic from './database/databaselogic.js';
import { runCommand } from './console/commands.js';

// Add these:
// REFACTOR: ws.js was split into ws/ (wsbase.js/socketioconnection.js/
// websocketserver.js/ws.js) -- see that folder's own header comments.
// `ws.WebsocketServer`/`ws.socketioConnection` below are unaffected, same
// external shape as before.
import ws from './ws/ws.js';
import DatabaseSelector from './database/databaseselector.js';

import { createInterface } from 'readline';

import { dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const readline = createInterface({
    input: process.stdin,
    output: process.stdout
});

// Set once closeServer() starts: new players are turned away and a second
// signal (or "exit" typed twice) doesn't start a second shutdown.
let shuttingDown = false;

const packageName = 'com.retrorpgonline2';

const IO_STATES = {
    MSG_BUYPRODUCT: 1,
    MSG_ERRORPRODUCT: 2
};

// Global setup

// Every console line is redacted and copied to console.log (see
// shared/server/logging.js).
teeConsoleToFile(__dirname + '/../console.log');

async function main(config) {
    const self = this;
    console.isEnabled = true;

    // Gates server.onConnect below -- flipped to true once the gold-field
    // migration that `new DatabaseHandlerClass(config)` kicks off (see
    // migrationReady in redis.js's constructor) resolves. The underlying
    // transport (WS.WebsocketServer's _protoServer.listen(), below) starts
    // accepting raw TCP/socket.io connections immediately on construction
    // regardless -- there's no clean hook to delay that without restructuring
    // ws.js -- so this flag is checked at the top of onConnect() instead: any
    // connection that arrives before migration finishes is closed immediately
    // rather than wired up to the game/login logic. Once true, this never
    // flips back.
    let migrationComplete = false;

    const production_config = new ProductionConfig(config, __dirname + '/../production_hosts');
    if (production_config.inProduction()) {
        Object.assign(config, production_config.getProductionSettings());
    }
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
    {
        const ips = Array.isArray(config.world_allowed_ips) ? config.world_allowed_ips : [];
        warnIfNoTls(
            'The gameserver listener (world_port)',
            config.world_protocol || config.protocol,
            ips.length === 0 || ips.some((ip) => !isLoopback(ip))
        );
    }

    const server = new ws.WebsocketServer(config);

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
    const worldListenConfig = Object.assign({}, config, {
        protocol: config.world_protocol || config.protocol,
        port: config.world_port || Number(config.port) + 1,
        max_http_buffer_size: 16 * 1024 * 1024,
        allowed_ips: config.world_allowed_ips
    });
    const worldServer = new ws.WebsocketServer(worldListenConfig);
    if (
        Array.isArray(config.world_allowed_ips) &&
        config.world_allowed_ips.length > 0
    ) {
        console.info(
            'Gameserver listener allows: ' + config.world_allowed_ips.join(', ')
        );
    } else {
        console.warn(
            'WARNING: "world_allowed_ips" is not set -- any address can reach the ' +
                'gameserver listener on port ' + worldListenConfig.port +
                '. Restrict it in config.json and/or the firewall.'
        );
    }
    console.info(
        'Gameserver listener on ' + worldListenConfig.ip + ':' + worldListenConfig.port +
            ' (' + worldListenConfig.protocol + ')'
    );

    // A gameserver must send WU_GAMESERVER_INFO with the right password this
    // soon after connecting, or it is disconnected.
    const WORLD_AUTH_TIMEOUT_MS = 10 * 1000;
    const metrics = config.metrics_enabled ? new Metrics(config) : null;

    console.info('Initializing RRO2 GameServer - World');

    try {
        const selectorModule = await DatabaseSelector(config);
        const DatabaseHandlerClass = selectorModule.default || selectorModule;

        const dbh = new DatabaseHandlerClass(config);
        setDatabase(new DatabaseLogic(dbh));
        console.log('REDIS SERVER CREATED!!!!!!!!!!!!!');

        // migrateGoldFields() (redis.js) starts running the instant the handler is
        // constructed above -- await its migrationReady promise here so
        // nothing past this point (including migrationComplete below) runs
        // until every player's legacy "gold" field has been split into
        // gold_0/gold_1. Deliberately left inside this same try/catch --
        // same fail-fast posture as a failed DB connection: a migration that
        // can't finish means gold_0/gold_1 can't be trusted for every player,
        // and silently refusing every connection forever is worse than a
        // loud crash at startup.
        console.info(
            'Running startup data migrations (ending with the readable storage format)...'
        );
        await DBLogic.migrationReady;
        console.info(
            'Startup data migrations complete -- now accepting connections.'
        );
    } catch (err) {
        console.error(
            'Database handler initialization / gold field migration failed:',
            err
        );
        process.exit(1);
    }

    migrationComplete = true;

    // Player rankings: rebuilt every few minutes and pushed to the gameservers.
    Leaderboard.start();

    // E-mail the new username to accounts renamed by the startup name
    // cleanup (database/redis/migrations/names.js sanitizeNames).
    sendRenameEmails();

    //const selector = DatabaseSelector(config);
    //selector(config);
    //DBH = databaseHandler = new selector(config);

    //console.log("REDIS SERVER CREATED!!!!!!!!!!!!!");

    const handleConnectWorld = (msg, conn) => {
        const wh = new WorldHandler(global, conn);
        conn._connection.worldHandler = wh;
        // FIX: the handler used to be pushed onto worldHandlers here, BEFORE
        // the gameserver had proved it knows user_password. Clients pick a
        // world by index into worldHandlers, so an unauthenticated (or
        // still-connecting) handler sitting ahead of the real one received
        // full player loads -- account data, bank, character, login token.
        // WorldHandler.handleGameServerInfo() now adds itself to the list
        // only after the password check passes.
        //
        // The gameserver link carries full player saves and the auction
        // list, so it gets a much larger decompression cap than a client.
        conn.maxInflateBytes = 64 * 1024 * 1024;

        setTimeout(() => {
            if (!wh.game_server) wh.rejectAuth('timeout');
        }, WORLD_AUTH_TIMEOUT_MS).unref();
        // Cleanup on disconnect is handled centrally by server.onDisconnect
        // below (it needs the full worldHandlers list to filter against).
    };

    const handleConnectUser = (msg, conn) => {
        // Drop-off counters (funnel.js): someone opened the game.
        funnelVisit(conn._connection && conn._connection.remoteAddress);

        // Shutting down: the gameservers are saving and about to close, so
        // don't let anyone start a session that would be cut off mid-load.
        if (shuttingDown) {
            conn.send([GameTypes.UserMessages.UC_ERROR, 'noserver']);
            conn.close('Server is shutting down.');
            return;
        }

        // FIX: a connecting user used to always get a (possibly empty)
        // UC_WORLDS list and a fully wired-up User object, even when no
        // gameserver has ever registered (or the last one dropped) -- the
        // player would land on a login screen with nothing in the world
        // dropdown and no clear indication why. If no worldHandler has a
        // `.world` set (the same truthy check the UC_WORLDS loop below
        // already uses -- see handleGameServerInfo() in worldhandler.js,
        // which only assigns `.world` after a gameserver authenticates),
        // there's nothing this connection could ever do, so reject it
        // immediately with a dedicated UC_ERROR code instead of the normal
        // handshake, matching the existing send-error-then-close pattern
        // used for e.g. bans (see User.checkUser in user/loginhandler.js).
        const hasActiveWorld = worldHandlers.some((wh) => wh.world);
        if (!hasActiveWorld) {
            console.warn(
                'handleConnectUser: rejecting connection -- no gameserver is currently online.'
            );
            conn.send([GameTypes.UserMessages.UC_ERROR, 'noserver']);
            conn.close('No gameserver is currently online.');
            return;
        }

        // FIX: was sha1(Date.now() + Math.random()) -- predictable, and this
        // value is the key the client's password blob is encrypted with.
        // Same 40-hex-char format as before.
        const hash = crypto.randomBytes(20).toString('hex');

        conn.hash = hash;
        // FIX: no longer logged -- it's the key that decrypts this
        // connection's password -- and neither is `config` itself, which
        // was written to console.log on every connection including
        // user_password, redis_password, world_key and smtp_password.
        console.info('version sent');
        console.info(`UC_VERSION: ${GameTypes.UserMessages.UC_VERSION}`);

        conn.sendUTF8(
            `1[${GameTypes.UserMessages.UC_VERSION},${config.version},"${conn.hash}"]`
        );

        const reply = [GameTypes.UserMessages.UC_WORLDS];
        for (const wh of worldHandlers) {
            const world = wh.world;
            if (!world) continue;

            // The world's stable id (see handleGameServerInfo in
            // worldhandler.js), not its position in the list.
            reply.push(wh.worldId);
            reply.push(world.name);
            reply.push(world.count);
            reply.push(world.maxCount);
        }
        conn.send(reply);

        const user = new User(global, conn);
        user.hashChallenge = conn.hash;

        conn.onClose((conn) => {
            if (user?.hasLoggedIn) {
                users.delete(user.name);
            }

            // FIX: if this client disconnected while a player login was still
            // mid-load (requested a world via sendPlayerToWorld/
            // createPlayerToWorld but never got the WU_PLAYER_LOADED
            // confirmation back), that world's WorldHandler would otherwise keep
            // this player's pendingLogins/playerLoadData/playerCreateData
            // entries around forever -- see abandonPendingLogin() in
            // worldhandler.js. `user.worldHandler`/`user.playerName` are only
            // set once a load has actually started, so this is a no-op for
            // connections that never got that far.
            if (user?.worldHandler && user.playerName) {
                user.worldHandler.abandonPendingLogin(user.playerName);
            }
        });
    };

    server.onConnect((conn) => {
        // FIX: without this check, a connection arriving while
        // migrateGoldFields() is still running would get wired up to the full
        // login/gameplay flow against a player database that might not be
        // fully migrated yet -- exactly the race the blocking startup migration
        // above exists to avoid. Reject and close instead of listening.
        if (!migrationComplete) {
            console.warn(
                'onConnect: rejecting connection -- gold field migration still in progress.'
            );
            conn.close(
                'Server is still starting up, please try again shortly.'
            );
            return;
        }

        const listener = (message) => {
            if (config.debug) console.info(`recv[0]=${message}`);
            if (!Array.isArray(message)) return;
            const action = parseInt(message[0], 10);
            message.shift();

            switch (action) {
                case GameTypes.UserMessages.CU_CONNECT_USER:
                    handleConnectUser(message, conn);
                    break;
                case GameTypes.UserMessages.WU_CONNECT_WORLD:
                    // Gameservers use the internal listener (worldServer).
                    console.warn(
                        'Public listener: refused gameserver connection attempt -- gameservers must use world_port.'
                    );
                    conn.close('Gameservers must connect on world_port.');
                    break;
            }
        };
        conn.listen(listener);
    });

    worldServer.onConnect((conn) => {
        if (!migrationComplete) {
            console.warn(
                'worldServer onConnect: rejecting connection -- gold field migration still in progress.'
            );
            conn.close('Server is still starting up, please try again shortly.');
            return;
        }

        // The only thing a connection on this listener may do first is
        // announce itself as a gameserver; WorldHandler then takes over
        // the connection and requires the password (handleGameServerInfo).
        conn.maxInflateBytes = 64 * 1024 * 1024;
        conn.listen((message) => {
            if (config.debug) console.info(`world recv[0]=${message}`);
            const action = Array.isArray(message)
                ? parseInt(message[0], 10)
                : NaN;
            if (action !== GameTypes.UserMessages.WU_CONNECT_WORLD) {
                console.warn(
                    'worldServer: unexpected first message ' + action + ', closing.'
                );
                conn.close('Expected WU_CONNECT_WORLD.');
                return;
            }
            message.shift();
            handleConnectWorld(message, conn);
        });
    });

    const handleDisconnect = (socket) => {
        console.log('disconnected - client');

        const wh = socket._connection?.worldHandler;
        if (wh) {
            wh.release();
            removeWorldHandler(wh);
        }
    };
    server.onDisconnect(handleDisconnect);
    worldServer.onDisconnect(handleDisconnect);

    server.onError((...args) => {
        console.error(args.join(', '));
    });
    worldServer.onError((...args) => {
        console.error('worldServer: ' + args.join(', '));
    });

    server.onRequestStatus(() => {
        // `getWorldDistribution`/`worlds` were never defined anywhere in this
        // codebase, so this threw a ReferenceError the moment anything invoked
        // the status callback. Build the distribution from the live
        // worldHandlers list instead, the same data used in handleConnectUser.
        const distribution = worldHandlers
            .filter((wh) => wh.world)
            .map((wh) => ({
                name: wh.world.name,
                count: wh.world.count,
                maxCount: wh.world.maxCount
            }));
        return JSON.stringify(distribution);
    });

    process.on('uncaughtException', (e) => {
        console.error('uncaughtException: ' + e.stack);
    });
    // The database code (database/redis/) is async: an error thrown inside
    // it rejects a promise nobody waits on. Log it like an uncaught
    // exception instead of letting Node stop the server.
    process.on('unhandledRejection', (e) => {
        console.error('unhandledRejection: ' + ((e && e.stack) || e));
    });

    // Socket.io events
    server._ioServer.on('connection', () => {
        console.log('connected');
    });

    server._ioServer.on('msg', (message) => {
        console.log('msg=' + JSON.stringify(message));
    });

    const signalHandler = () => closeServer();

    process.on('SIGINT', signalHandler);
    process.on('SIGTERM', signalHandler);
    process.on('SIGQUIT', signalHandler);
    // FIX: SIGHUP wasn't handled, so `tmux kill-session` (what the launch
    // script used to do) or closing the console window on Windows killed
    // the userserver on the spot -- the gameservers were never told to save
    // or close.
    process.on('SIGHUP', signalHandler);
    // FIX: readline puts the terminal in raw mode, so Ctrl+C arrives here as
    // a keypress instead of a SIGINT signal. With no listener readline just
    // closed the console and the server kept running.
    readline.on('SIGINT', signalHandler);

    cmdPrompt();
}

// FIX: checkSaved() waited forever for every world to report fully saved --
// a single failed Redis write (whose callback never fires) or a player load
// that never completed kept the counters from ever finishing, and shutdown
// hung. Give up and exit after this long.
const SAVE_TIMEOUT_MS = 60 * 1000;

// After UW_WORLD_CLOSE, wait at most this long for the gameservers to
// disconnect before exiting anyway.
const CLOSE_TIMEOUT_MS = 10 * 1000;

// Only gameservers that passed the password check have a world to save;
// a half-connected one would never answer and hold shutdown to the timeout.
function activeWorldHandlers() {
    return worldHandlers.filter((wh) => wh.game_server && wh.world);
}

function checkSaved() {
    const deadline = Date.now() + SAVE_TIMEOUT_MS;
    const allSavedInterval = setInterval(() => {
        console.info('allSavedInterval');

        const allSaved = activeWorldHandlers().every((wh) => wh.savedWorldState());
        const timedOut = Date.now() > deadline;
        if (timedOut && !allSaved) {
            console.error(
                'checkSaved: timed out after ' + SAVE_TIMEOUT_MS / 1000 +
                    's waiting for saves to finish -- exiting anyway.'
            );
        }

        if (allSaved || timedOut) {
            clearInterval(allSavedInterval);
            console.info('All worlds saved -- telling the gameservers to close.');
            for (const wh of activeWorldHandlers()) {
                // FIX: a send that threw here skipped waitForWorldsToClose()
                // below, so the process never exited.
                try {
                    wh.sendWorldClose();
                } catch (e) {
                    console.error('sendWorldClose failed: ' + ((e && e.stack) || e));
                }
            }
            waitForWorldsToClose();
        }
    }, 500);
}

// Each gameserver disconnects as it exits (main.safe_exit), which removes
// it from worldHandlers. Exit once they've all gone, or after a timeout.
function waitForWorldsToClose() {
    const deadline = Date.now() + CLOSE_TIMEOUT_MS;
    const poll = setInterval(() => {
        const left = activeWorldHandlers().length;
        if (left === 0 || Date.now() > deadline) {
            clearInterval(poll);
            if (left > 0) {
                console.warn(left + ' gameserver(s) did not disconnect in time -- exiting anyway.');
            } else {
                console.info('All gameservers closed -- userserver exiting.');
            }
            // A moment for the last log lines to reach console.log.
            setTimeout(() => process.exit(0), 500);
        }
    }, 250);
}

function closeServer() {
    if (shuttingDown) {
        console.info('closeServer: already shutting down, please wait...');
        return;
    }
    shuttingDown = true;
    // FIX: SIGHUP is handled (so a closed terminal still saves), which means
    // `tmux kill-session` no longer kills the process -- and once shutdown
    // has started, that SIGHUP is ignored as "already shutting down". If
    // anything in the save/close chain stalled, the process lived on with no
    // terminal. This deadline ends it whatever happens; it is a little past
    // the longest the normal path can take (save timeout + close timeout).
    setTimeout(() => {
        console.error('closeServer: shutdown did not finish in time -- forcing exit.');
        process.exit(1);
    }, SAVE_TIMEOUT_MS + CLOSE_TIMEOUT_MS + 5000).unref();
    console.info(
        'Shutting down: saving ' + activeWorldHandlers().length +
            ' gameserver(s), then closing them.'
    );
    readline.close();
    saveServer();
    checkSaved();
}

function saveServer() {
    console.log('saving server!');
    for (const wh of activeWorldHandlers()) {
        wh.sendWorldSave();
    }
}

function getConfigFile(path) {
    return new Promise((resolve, reject) => {
        fs.readFile(path, 'utf8', (err, json_string) => {
            if (err) {
                resolve(null);
            } else {
                try {
                    resolve(JSON.parse(json_string));
                } catch (e) {
                    reject(e);
                }
            }
        });
    });
}

// --- Entry point ---
const defaultConfigPath = './config.json';
let customConfigPath = './config_local.json';

if (process.argv[2]) {
    customConfigPath = process.argv[2];
}

(async () => {
    try {
        const defaultConfig = await getConfigFile(defaultConfigPath);
        const localConfig = await getConfigFile(customConfigPath);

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
    } catch (err) {
        console.error('Config loading error:', err);
        process.exit(1);
    }
})();

// Helper (if needed)
// FIX: this used readline.question(), which takes one line and was re-armed
// 100 ms later, so lines arriving together (a paste of several commands, or
// commands piped in) were dropped after the first. Every line is run now,
// in order.
const cmdPrompt = () => {
    let consoleClosed = false;
    readline.on('close', () => (consoleClosed = true));
    readline.setPrompt('Command: ');
    readline.on('line', (line) => {
        if (consoleClosed) return;
        runCommand(line, { closeServer, saveServer });
        if (!consoleClosed) readline.prompt();
    });
    readline.prompt();
};
