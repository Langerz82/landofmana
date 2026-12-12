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

import LogModule from 'log';
import fs from 'fs';
import util from 'util';
import crypto from 'crypto';
import { redact } from './redact.js';
import BISON from 'bison';
const useBison = false;
import WS from './ws/ws.js';

import ProductionConfig from './productionconfig.js';
import UserHandler from './user/userhandler.js';
import WorldHandler from './user/worldhandler.js';

import UserMessages from './user/usermessage.js';

//import RedisServer from 'redis-server';

import _ from 'underscore';
import WorldServer from './worldserver.js';
import { Types } from './common.js';
import readlineModule from 'readline';
import { fileURLToPath } from 'url';
import path from 'path';
import Scheduler from './scheduler.js';
import { initClientData } from './clientdata.js';

// NOTE: ES modules have no `__dirname`/`__filename` (those are CommonJS-only
// module wrapper variables). This is the standard replacement, needed so
// the `log_file` stream below (which uses `__dirname`) keeps working.
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const readline = readlineModule.createInterface({
    input: process.stdin,
    output: process.stdout
});

let packageName = 'com.retrorpgonline2';

//let verifier = null;

// FIX: was `let` but never reassigned anywhere in this file.
const IO_STATES = {
    MSG_BUYPRODUCT: 1,
    MSG_ERRORPRODUCT: 2
};

// The G_*/ATTACK_*/mobState constants that used to live here have moved to
// constants.js -- main.js is the process entry point (config loading,
// bootstrap, shutdown), not a natural home for values that ~25 unrelated
// files across area/, entity/, map/, packets/, etc. need just to get a tile
// size or a debug flag. See constants.js for the full history/rationale.
// G_DEBUG is re-exported here (via `export { G_DEBUG }` below) purely so
// main() can read the post-startup value in its own console.info call;
// setG_DEBUG() is what actually flips it once config.json is read.
import {
    setG_DEBUG,
    G_DEBUG,
    setG_MAX_LATENCY,
    G_MAX_LATENCY
} from './constants.js';
export { G_DEBUG };

let SAVING_SERVER = false;
let AUCTION_SAVED = false;
let PLAYERS_SAVED = false;
let LOOKS_SAVED = false;

let IS_EXITING = false;

//GDATE = new Date();

/* global log, Player, databaseHandler */

//var worldHandler;
let userHandler = null;
//var main = null;
//var world = null;

//var userHandler;

//worlds = [];
// FIX: `global.server`/`global.world` were only ever set here, to `null`,
// and never resynced when `server`/`world` are actually assigned real
// values further down (in main()) -- so anything reading `global.server`/
// `global.world` would always see `null`. Nothing in gameserver/js
// currently reads them (confirmed via search), but the pattern is
// dangerous to leave as-is since `global.log` right below does resync
// correctly and invites the same assumption here. The initial `global.*=`
// lines are dropped (assigning `null`/`undefined` to a global achieves
// nothing); `global.server`/`global.world` are now set at the same time as
// the real assignment, in main() below.
let server = null;
let world = null;

// `players`/`hashes` are mutated in place (Map#set/#delete) rather than
// reassigned, so they're safe to export as `const` for the other converted
// files (worldserver.js) that previously reached them as a leaked global.
export const players = new Map();
global.players = players;
//players = [];
export const hashes = new Map();
global.hashes = hashes;

const Main = {};

// NOTE: kept exactly as in the original -- `Main` is exported here, but
// every method actually added below (checkSaved, safe_exit, saveServer,
// closeServer) is attached to the lowercase `main` *function*, not to this
// `Main` object. That mismatch is a pre-existing quirk of the original
// source (and, since nothing in this project ever required './main' for
// its exports, it was never actually exercised); it has not been "fixed"
// here since that's a logic change outside the scope of the ES module
// conversion.
export default Main;

// FIX: `global.MainConfig = config` further down (in main()) updated the
// global but never the exported `MainConfig` binding declared here, so any
// future `import { MainConfig } from './main.js'` would always see
// `undefined` even after startup. No current importer relies on this
// (confirmed via search), but fixed at the source (see main() below, which
// now assigns both) rather than left as a trap. Dropped the pointless
// `global.MainConfig = MainConfig` (undefined) init line for the same
// reason as `server`/`world` above.
export let MainConfig;

export let log;
global.log = log;
export let gConnection;

const log_file = fs.createWriteStream(__dirname + '/../console.log', {
    flags: 'w'
});

// FIX: mirrors the identical fix in userserver/js/main.js (see that file's
// own FIX comments for the full rationale). log_file above was declared
// but never wired up -- the only place that would have used it,
// `//console.log = console.info;` in main() below, is commented out -- so
// nothing here has ever written non-stdout output to console.log.
// console.warn/console.error go to stderr by default, so under
// gameserver-linux.sh's `node ./js/main > console.log` (stdout only, no
// `2>&1`) or gameserver-win.bat's `node js/main` (no redirection at all),
// warn/error output never reached the file. Wiring log_file up directly
// here -- and calling THROUGH to the real console.log/info/warn/error
// (not replacing them outright) so a debugger attached via
// `--inspect`/`--inspect-brk` still sees output over the V8 Inspector
// protocol, which only fires from inside the real console methods --
// fixes both.
//
// Also removed `> console.log` from gameserver-linux.sh/
// gameserver-inspect-linux.sh: this file writing console.log itself, PLUS
// the shell also redirecting stdout to that exact same path, is two
// independent writers racing on one file -- confirmed by reproducing it
// (missing lines, a byte dropped mid-word) when tracking down the
// identical setup on the userserver side. Only one of the two can safely
// own the file; this is now it, and dropping the shell redirect also means
// `tmux attach -t rro2-game` shows live output again instead of nothing
// (stdout no longer gets diverted away from the pane into the file).
const originalConsole = {
    log: console.log.bind(console),
    info: console.info.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console)
};

// SECURITY: every console line is passed through redact() (see redact.js)
// before it reaches console.log or the terminal, so the client's encrypted
// password and stored player password hashes/salts never get logged, no matter which call site produced the line. When nothing
// was redacted the original args are passed through untouched, so the
// inspector still gets real objects; when something was, it gets the
// redacted string instead.
function teeToLogFile(originalFn) {
    return (...args) => {
        const line = util.format(...args);
        const safeLine = redact(line);
        log_file.write(safeLine + '\n');
        if (safeLine === line) originalFn(...args);
        else originalFn(safeLine);
    };
}

console.log = teeToLogFile(originalConsole.log);
console.info = teeToLogFile(originalConsole.info);
console.warn = teeToLogFile(originalConsole.warn);
console.error = teeToLogFile(originalConsole.error);

// FIX: "uncaughtException: Error: write EIO" (or EPIPE). The terminal this
// process writes to can disappear while it keeps running -- the tmux
// session/pane is killed (the *-linux.sh scripts start with
// `tmux kill-session`), the tmux server dies, or an SSH session that started
// node without tmux disconnects. SIGHUP is caught below to save and close
// gracefully, so the process lives on, and from then on every console call
// and the readline "Command:" prompt fail to reach the dead tty. With no
// 'error' listener on the stream that error is thrown as an uncaught
// exception, whose handler logs it with console.error -- which writes to
// the same dead tty again. Swallow just those terminal-gone errors: the
// log_file copy above and the inspector (--inspect) still get every line.
const TTY_GONE_CODES = new Set(['EIO', 'EPIPE', 'ENOTCONN', 'EBADF']);
for (const stream of [process.stdout, process.stderr, process.stdin]) {
    stream.on('error', (err) => {
        if (err && TTY_GONE_CODES.has(err.code)) return;
        throw err;
    });
}

/*var get_connect_string = function () {
    if (MainConfig)
      return MainConfig.protocol+'://'+MainConfig.address+':'+MainConfig.port;
    return null;
}*/

function main(config) {
    log = new LogModule(LogModule.INFO || LogModule.DEBUG || LogModule.ERROR);
    global.log = log;
    console.isEnabled = true;

    Object.defineProperty(log, 'log', {
        value: undefined,
        writable: true,
        enumerable: true
    });
    Object.defineProperty(log, 'info', {
        value: undefined,
        writable: true,
        enumerable: true
    });
    Object.defineProperty(log, 'warn', {
        value: undefined,
        writable: true,
        enumerable: true
    });
    Object.defineProperty(log, 'error', {
        value: undefined,
        writable: true,
        enumerable: true
    });

    //main = this;
    // NOTE: `self` used to be declared twice with `var self = this;` in
    // this function (harmless under `var` -- same binding, same value both
    // times, since `this` can't change mid-function) -- a SyntaxError under
    // `let`/`const`. Neither declaration is actually read anywhere in this
    // function, but consolidating to one rather than deleting outright to
    // keep this a mechanical var->const pass rather than a dead-code prune.
    const self = this;

    // redirect stdout / stderr
    log.log = function (d) {
        //
        const txt = 'LOG: ' + util.format(d) + '\n';
        console.info(txt);
    };
    log.info = function (d) {
        //
        const txt = 'INFO: ' + util.format(d) + '\n';
        console.info(txt);
    };
    log.warn = function (d) {
        //
        const txt = 'WARN: ' + util.format(d) + '\n';
        console.warn(txt);
    };
    log.error = function (d) {
        //
        const txt = 'ERROR: ' + util.format(d) + '\n';
        console.error(txt);
    };

    const production_config = new ProductionConfig(config);
    if (production_config.inProduction()) {
        _.extend(config, production_config.getProductionSettings());
    }

    // Config-driven override of the G_DEBUG master switch (see the NOTE on
    // its declaration above): `"debug": 1` in config.json (or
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
    // FIX: also assign the exported `MainConfig` binding (see declaration
    // above), not just `global.MainConfig` -- previously only the global
    // was kept in sync.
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
    MainConfig = config;
    global.MainConfig = config;

    // FIX: also assign `global.server`, kept in sync with the local
    // `server` variable (see declaration above).
    server = new WS.WebsocketServer(config);
    // shared data + client maps pushed to the game clients (clientdata.js)
    initClientData(config);
    global.server = server;

    // FIX: removed `const lastTotalPlayers = 0;` -- never read or updated
    // anywhere below; the world-status reporting code recomputes the player
    // distribution fresh via getWorldDistribution() instead, so this was
    // dead leftover state from an earlier version of that reporting logic.

    console.info('Initializing RRO2 GameServer - World ' + worldId);

    world = new WorldServer('world', config.nb_players_per_world, server);
    // FIX: also assign `global.world`, kept in sync with the local `world`
    // variable (see declaration above).
    global.world = world;
    world.run();
    world.name = config.world_name;

    //server.closeServer = main.closeServer;
    //server.exit = main.exit;
    //server.saveServer = main.saveServer;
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

        server.userConn.onConnectUser(function (conn) {
            gConnection = conn;
            console.info('onConnectUser - Connected');
            this.send([Types.UserMessages.WU_CONNECT_WORLD]);

            console.info('server.enterWorld');
            userHandler = new UserHandler(main, server, world, conn);
            server.userHandler = userHandler;
            world.userHandler = userHandler;

            //setTimeout(function () {
            userHandler.sendWorldInfo(config);
            //}, 10000);
        });
    });
    server.start();

    server.onConnect(function (conn) {
        //var self = this;

        const current_date = new Date().valueOf().toString();
        const random = Math.random().toString();
        const hash = crypto
            .createHash('sha1')
            .update(current_date + random)
            .digest('hex');
        conn.hash = hash;
        console.info('main - onConnect: hash=' + hash);

        // PERF: this dumped the entire (unchanging, since startup) server
        // config on every single client connection -- gated behind
        // G_DEBUG like the rest of this file's per-connection logging.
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
        // FIX: this used to snapshot `wh.userConnection = server.userHandler
        // ? server.userHandler.connection : null` once, right here, at
        // player-connect time. `server.userHandler` is only assigned inside
        // the async server.userConn.onConnectUser(...) callback above (fires
        // once this gameserver's own connection to the userserver
        // completes), so any player who connected before that finished (a
        // server restart racing reconnecting clients, or a slow/flaky
        // userserver link) got a permanent `null` snapshot -- it was never
        // re-assigned for the rest of that session. Since disconnect-time
        // save is normally the only save a session gets, every subsequent
        // sendToUserServer() call (including the disconnect save itself)
        // silently no-op'd, silently dropping that player's data (e.g. an
        // item equipped right before disconnecting never persisted).
        // worldhandler.js's sendToUserServer() now looks up
        // `this.main.userHandler` live at send-time instead of relying on a
        // cached snapshot, so no assignment is needed here at all.

        conn.worldHandler = wh;
    });

    server.enterWorld = function (conn) {
        console.info('server.enterWorld');
        //console.info(JSON.stringify(conn));
        //var user = new User(self, conn);
        /*var user = {};
        user.hashChallenge = conn.hash;
        user.world = world;
        user.conn = conn;

        return user;*/
    };

    server.onError(function () {
        console.error(Array.prototype.join.call(arguments, ', '));
    });

    // FIX: `worlds` (plural) was never declared anywhere -- this server is
    // single-world (the module-scoped `world`, singular, used everywhere
    // else). Underscore's _.each on undefined silently no-ops instead of
    // throwing, so this status callback always returned an empty
    // distribution. Wrap the single world in an array for the helper below.
    server.onRequestStatus(function () {
        return JSON.stringify(getWorldDistribution([world]));
    });

    process.on('uncaughtException', function (e) {
        // Display the full error stack, to aid debugging

        console.error('uncaughtException: ' + e.stack);
    });

    server._ioServer.on('connection', (socket) => {
        console.log('connected');
    });

    server._ioServer.on('disconnect', function () {
        console.log('disconnected');
    });

    server._ioServer.on('msg', (message) => {
        console.log('msg=' + JSON.stringify(message));
        //io.emit('msg', message);
    });

    /*server._ioServer.connect(1342, "localhost", function () {
    console.info("connected");
  })*/

    const signalHandler = function () {
        main.closeServer();
    };

    process.on('SIGINT', signalHandler);
    process.on('SIGTERM', signalHandler);
    process.on('SIGQUIT', signalHandler);
    process.on('SIGHUP', signalHandler);

    // FIX: this SIGINT-forwarding registration used to live inside cmdPrompt
    // itself, which re-invokes on every command via setTimeout -- each call
    // added a NEW "SIGINT" listener to the shared `readline` object without
    // ever removing the previous one. After enough admin commands, a single
    // Ctrl+C would re-emit "SIGINT" once per accumulated listener, running
    // main.closeServer() (and its saveServer/readline.close/checkSaved chain)
    // multiple times concurrently. Register it once, here, outside the
    // recursive function.
    if (process.platform === 'win32') {
        readline.on('SIGINT', function () {
            process.emit('SIGINT');
        });
    }

    const cmdPrompt = function () {
        if (!IS_EXITING && readline) {
            readline.question('Command:', function (line) {
                //console.info("line: " + line);
                getInput(line);

                //Utils.utilSleep(100);
                setTimeout(cmdPrompt, 100);
            });
        }
    };
    /*var cmdStart = function () {
    cmdPrompt();
  };*/

    cmdPrompt();
    //setInterval(cmdPrompt, 1000);
    /*process.nextTick(function () {
    for (var w of worlds)
      worlds.update();
  });*/
}

function modgems(args) {
    const playerName = args[0];
    // FIX: unparsed, so `modgems bob abc` set that player's gems to NaN.
    const gems = parseInt(args[1], 10);
    if (isNaN(gems)) return;

    const player = world.getPlayerByName(playerName);
    // FIX: modifyGems() is defined on PlayerItems (player.items), not on
    // player.user (which just holds account data like .gems/.looks) -- this
    // threw "not a function" whenever an admin ran the modgems console command.
    if (player && player.items) player.items.modifyGems(gems);
}

function modgold(args) {
    const playerName = args[0];
    // FIX: this was passed straight through as the raw console-input
    // string. PlayerItems.modifyGold() checks `this.gold[type]+gold < 0`
    // BEFORE parseInt-ing `gold` (it only parses right before applying the
    // change), so a string argument here triggered JS string concatenation
    // in that guard (e.g. 100 + "-50" -> "100-50", a non-numeric string
    // that always fails `< 0`) -- silently defeating the check meant to
    // stop this admin command from driving a player's gold negative.
    // Parsing here, like every other caller of modifyGold already does,
    // keeps the guard working as a real numeric comparison.
    const gold = parseInt(args[1], 10);
    // FIX: a non-numeric args[1] (bad console input) parses to NaN, and
    // `NaN < 0` is false, so the same negative-balance guard above would
    // let it straight through and corrupt this.gold[type] to NaN. Reject
    // it here rather than trusting the guard to catch it.
    if (isNaN(gold)) return;

    const player = world.getPlayerByName(playerName);
    // FIX: modifyGold() is defined on PlayerItems (player.items), not on
    // Player itself -- this threw "not a function" whenever an admin ran
    // the modgold console command.
    if (player && player.items) player.items.modifyGold(gold);
}

function banplayer(args) {
    const playerName = args[0];
    const duration = parseInt(args[1], 10);
    if (!duration) {
        console.info('banplayer - provide how many days banned.');
        return;
    }
    world.ban.banplayer(playerName, duration);
}

function banuser(args) {
    const username = args[0];
    const duration = parseInt(args[1], 10);
    if (!duration) {
        console.info('banuser - provide how many days banned.');
        return;
    }
    world.ban.banuser(username, duration);
}

function notify(args) {
    world.notifyWorld(args.join(' '));
}

function getInput(cmd) {
    const args = cmd.split(' ');
    const cmdarg = args[0];
    args.shift();
    console.info('cmd: ' + cmd);

    switch (cmdarg) {
        case 'notify':
        case 'say':
        case 'announce':
            notify(args);
            break;
        case 'banplayer':
            banplayer(args);
            break;
        case 'banuser':
            banuser(args);
            break;
        case 'modgems':
            modgems(args);
            break;
        case 'modgold':
            modgold(args);
            break;
        case 'exit':
        case 'quit':
        case 'q':
        case 'x':
            main.closeServer();
            break;
        case 's':
        case 'save':
            main.saveServer();
            break;
        case 'forcequit':
            main.closeServer();
            break;
        case 'reloadauction':
            reloadAuction();
            break;
        default:
            console.info('Unknown command.');
    }
}

// FIX: same undefined `worlds` (plural) issue as onRequestStatus above --
// this server only ever has the single module-scoped `world`. Beyond that,
// world.auction.load() was called with no argument at all -- auction data
// only ever arrives asynchronously as a push from the userserver (see
// user/userhandler.js#handleLoadPlayerAuctions), there's no message this
// server can send to request a fresh copy on demand. That undefined `data`
// made it into Auction.load()'s `for (const rec of data)` loop and threw
// "data is not iterable", caught only by the top-level uncaughtException
// handler -- so the command silently did nothing useful (and spammed the
// error log) instead of reloading anything. auction.js's load() now guards
// against non-array input and no-ops safely, but there's still nothing
// meaningful for this command to do until a request/response message to
// the userserver exists, so it just logs that explicitly instead of
// pretending to succeed.
function reloadAuction() {
    console.info(
        'reloadauction: no on-demand auction data source from the ' +
            'userserver exists -- auction data is only refreshed via ' +
            'UW_LOAD_PLAYER_AUCTIONS pushes. No-op.'
    );
}

function getWorldDistribution(worlds) {
    const distribution = [];

    // FIX: World (worldserver.js) never defines a `playerCount` property --
    // connected players are tracked in `self.players`, an array, so
    // `world.playerCount` was always undefined. Every status poll of this
    // (e.g. server.onRequestStatus) reported `[undefined]` instead of the
    // real player count for each world. Use `players.length` instead.
    _.each(worlds, function (world) {
        distribution.push(world.players.length);
    });
    return distribution;
}

function getConfigFile(path, callback) {
    fs.readFile(path, 'utf8', function (err, json_string) {
        if (err) {
            //console.info("This server can be customized by creating a configuration file named: " + err.path);
            callback(null);
        } else {
            // FIX: this JSON.parse ran unguarded -- a config file with a
            // syntax error (a stray comma, a missing quote) crashed with a
            // raw, unhelpful "Unexpected token" SyntaxError instead of
            // pointing at the actual problem. This is a startup-time,
            // operator-controlled file (not client input), so failing loudly
            // is the right call -- but with a clear error naming the file,
            // not an opaque stack trace.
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

// PERF: was setInterval(fn, 500) + clearInterval() once world.isSaved()
// went true. Routed through the shared Scheduler (gameserver/js/scheduler.js)
// as a self-rescheduling schedule() call instead -- Scheduler.every() isn't
// used here because it has no cancel support (nothing else that uses it
// needs to stop), but this loop genuinely needs to stop once saving
// completes; not rescheduling the next poll is the equivalent of the old
// clearInterval(). 500ms is far coarser than Scheduler's 50ms resolution,
// and this only ever runs once, briefly, during graceful shutdown, so
// there's no measurable win here -- purely for consistency with the rest of
// the codebase's timer usage.
main.checkSaved = function () {
    console.info('Main - checkSaved!');
    const poll = function () {
        //console.info("world.PLAYERS_SAVED:"+world.PLAYERS_SAVED);
        //console.info("world.AUCTIONS_SAVED:"+world.AUCTIONS_SAVED);
        //console.info("world.LOOKS_SAVED:"+world.LOOKS_SAVED);
        if (world.isSaved()) {
            main.safe_exit();
            return;
        }
        Scheduler.schedule(poll, 500);
    };
    Scheduler.schedule(poll, 500);
};

main.safe_exit = function () {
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
    // PERF: was its own setTimeout; routed through the shared Scheduler
    // (gameserver/js/scheduler.js) instead. Fires exactly once per server
    // process lifetime (shutdown), so like checkSaved() above this is a
    // consistency change, not a measurable win -- 200ms tolerates
    // Scheduler's 50ms resolution with room to spare either way.
    Scheduler.schedule(function () {
        process.exit();
    }, 200);
};

/*function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}*/

main.saveServer = function () {
    console.info('Main - saveServer!');
    // FIX: used to process.exit(1) when the userserver wasn't connected,
    // so typing `save` too early killed the server. Report instead, and let
    // closeServer() decide whether to exit.
    if (world && userHandler) {
        world.userHandler = userHandler;
        world.save();
        return true;
    }
    console.warn('Main - saveServer: user server not connected, nothing saved.');
    return false;
};

main.closeServer = function () {
    console.info('Main - closeServer!');
    IS_EXITING = true;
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
