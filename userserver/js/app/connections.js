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

// What happens when something connects: players on the public listener,
// gameservers on the internal one (see bootstrap.js for the two listeners).

import crypto from 'crypto';
import { GameTypes } from '../core/common.js';
import { worldHandlers, removeWorldHandler, users } from '../core/context.js';
import { funnelVisit } from '../services/funnel.js';
import User from '../user/user.js';
import WorldHandler from '../world/worldhandler.js';

// A gameserver must send WU_GAMESERVER_INFO with the right password this
// soon after connecting, or it is disconnected.
const WORLD_AUTH_TIMEOUT_MS = 10 * 1000;

// The same for a game client that doesn't even say hello (CU_CONNECT_USER), and
// how long one may sit at the login screen.
const HELLO_TIMEOUT_MS = 30 * 1000;
const LOGIN_TIMEOUT_MS = 30 * 60 * 1000;

// SECURITY: connections that never logged in were kept for as long as they
// liked, and there are only so many connection ids. Closes conn after ms unless
// done() by then.
function closeUnless(conn, ms, done, why) {
    setTimeout(() => {
        if (conn.isClosed || done()) return;
        conn.close(why);
    }, ms).unref();
}

// The gameserver link carries full player saves and the auction list, so it
// gets a much larger decompression cap than a client.
const WORLD_MAX_INFLATE_BYTES = 64 * 1024 * 1024;

// A game client: send it the protocol version, its password key and the
// world list, then hand the connection to a User.
function handlePlayerConnect(conn, config, lifecycle) {
    // Drop-off counters (services/funnel.js): someone opened the game.
    funnelVisit(conn._connection && conn._connection.remoteAddress);

    // Shutting down: the gameservers are saving and about to close, so
    // don't let anyone start a session that would be cut off mid-load.
    if (!lifecycle.isRunning) {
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
    // already uses -- see handleGameServerInfo() in world/worldhandler.js,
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
        // world/worldhandler.js), not its position in the list.
        reply.push(wh.worldId);
        reply.push(world.name);
        reply.push(world.count);
        reply.push(world.maxCount);
    }
    conn.send(reply);

    const user = new User(conn);
    user.hashChallenge = conn.hash;
    closeUnless(conn, LOGIN_TIMEOUT_MS, () => user.loadedUser || user.authPending, 'No login.');

    conn.onClose((conn) => {
        if (user?.hasLoggedIn && users.get(user.name) === user) {
            users.delete(user.name);
        }

        // FIX: if this client disconnected while a player login was still
        // mid-load (requested a world via sendPlayerToWorld/
        // createPlayerToWorld but never got the WU_PLAYER_LOADED
        // confirmation back), that world's WorldHandler would otherwise keep
        // this player's pendingLogins/playerLoadData/playerCreateData
        // entries around forever -- see abandonPendingLogin() in
        // world/playerloading.js. `user.worldHandler`/`user.playerName` are only
        // set once a load has actually started, so this is a no-op for
        // connections that never got that far.
        if (user?.worldHandler && user.playerName) {
            user.worldHandler.abandonPendingLogin(user.playerName, user);
        }
    });
}

// A gameserver: from here its WorldHandler owns the connection. It is not in
// worldHandlers (so not a world players can pick) until its password has been
// checked -- WorldHandler.handleGameServerInfo() adds it.
function handleWorldConnect(conn) {
    const wh = new WorldHandler(conn);
    conn._connection.worldHandler = wh;
    // FIX: this used to answer UW_AUTH_FAILED, which a gameserver takes for a
    // wrong password: it never tried again and ran on with nothing saved. One
    // that was only slow connects again by itself after a plain close.
    closeUnless(conn, WORLD_AUTH_TIMEOUT_MS, () => wh.game_server, 'No WU_GAMESERVER_INFO.');
}

function handleDisconnect(conn) {
    console.log('disconnected - client');
    const wh = conn._connection?.worldHandler;
    if (wh) {
        wh.release(conn.closeReason);
        removeWorldHandler(wh);
    }
}

export function attachPlayerListener(server, config, lifecycle) {
    server.onConnect((conn) => {
        let greeted = false;
        closeUnless(conn, HELLO_TIMEOUT_MS, () => greeted, 'No CU_CONNECT_USER.');
        conn.listen((message) => {
            if (config.debug) console.info(`recv[0]=${message}`);
            if (!Array.isArray(message)) return;
            switch (parseInt(message[0], 10)) {
                case GameTypes.UserMessages.CU_CONNECT_USER:
                    greeted = true;
                    handlePlayerConnect(conn, config, lifecycle);
                    break;
                case GameTypes.UserMessages.WU_CONNECT_WORLD:
                    // Gameservers use the internal listener.
                    console.warn(
                        'Public listener: refused gameserver connection attempt -- gameservers must use world_port.'
                    );
                    conn.close('Gameservers must connect on world_port.');
                    break;
            }
        });
    });
    server.onDisconnect(handleDisconnect);
    server.onError((...args) => {
        console.error(args.join(', '));
    });
    // The connected worlds, for the hosting status check.
    server.onRequestStatus(() =>
        JSON.stringify(
            worldHandlers
                .filter((wh) => wh.world)
                .map((wh) => ({
                    name: wh.world.name,
                    count: wh.world.count,
                    maxCount: wh.world.maxCount
                }))
        )
    );
}

export function attachWorldListener(worldServer, config) {
    worldServer.onConnect((conn) => {
        conn.maxInflateBytes = WORLD_MAX_INFLATE_BYTES;
        let greeted = false;
        closeUnless(conn, WORLD_AUTH_TIMEOUT_MS, () => greeted, 'No WU_CONNECT_WORLD.');
        // The only thing a connection on this listener may do first is
        // announce itself as a gameserver; WorldHandler then takes over
        // the connection and requires the password (handleGameServerInfo).
        conn.listen((message) => {
            if (config.debug) console.info(`world recv[0]=${message}`);
            const action = Array.isArray(message) ? parseInt(message[0], 10) : NaN;
            if (action !== GameTypes.UserMessages.WU_CONNECT_WORLD) {
                console.warn('worldServer: unexpected first message ' + action + ', closing.');
                conn.close('Expected WU_CONNECT_WORLD.');
                return;
            }
            greeted = true;
            handleWorldConnect(conn);
        });
    });
    worldServer.onDisconnect(handleDisconnect);
    worldServer.onError((...args) => {
        console.error('worldServer: ' + args.join(', '));
    });
}
