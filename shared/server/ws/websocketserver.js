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

// The http(s) + socket.io listener clients (and, on the userserver, the
// gameservers) connect to. Each connection becomes a SocketioConnection.
//
// Optional config fields: https_cert/https_key (file paths), allowed_ips
// (array), max_http_buffer_size (bytes), pingInterval / pingTimeout (ms,
// socket.io's: how soon a silent connection is given up), max_connections_per_ip
// (0 or left out: no limit), confirm_messages (confirm()), trusted_proxies (array: connectionlimit.js clientAddress()).

import fs from 'fs';
import http from 'http';
import https from 'https';
import { sServer } from './wsbase.js';
import { wsConfig } from './wsconfig.js';
import { CONNECTION_ID_MIN, ENTITY_ID_MAX } from '../ids.js';
import SocketioConnection from './socketioconnection.js';
import ConnectionLimit, { clientAddress, normalizeIp } from './connectionlimit.js';

// confirm(): of how many senders, and how many messages of each, it is remembered
// that they have arrived.
const SENDERS_MAX = 50;
const RECEIVED_MAX = 20000;

// SECURITY: bytes a message may have; who sends more is disconnected. A player's longest,
// the list of everything they no longer see (CW_WHO), is about 7000.
const MESSAGE_MAX = 32 * 1024;

export default class WebsocketServer extends sServer {
    // Per-instance connection table and id counter.
    _connections = {};
    _counter = 0;

    constructor(config) {
        super();
        const self = this;
        // sender -> the ids of its messages that have arrived; null: not kept
        this._received = config.confirm_messages ? new Map() : null;

        // A configured but unreadable cert/key stops startup with a clear
        // message naming the config field.
        const app = {};
        if (config.https_cert) {
            try {
                app.cert = fs.readFileSync(config.https_cert);
            } catch (err) {
                throw new Error(
                    'WebsocketServer: failed to read config.https_cert ("' +
                        config.https_cert +
                        '"): ' +
                        err.message
                );
            }
        }
        if (config.https_key) {
            try {
                app.key = fs.readFileSync(config.https_key);
            } catch (err) {
                throw new Error(
                    'WebsocketServer: failed to read config.https_key ("' +
                        config.https_key +
                        '"): ' +
                        err.message
                );
            }
        }

        const protocol = config.protocol === 'https' ? https : http;

        const client_connect = (socket) => {
            console.info(
                'Client socket connected from ' + socket.conn.remoteAddress
            );
            socket.remoteAddress = socket.conn.remoteAddress;

            const c = new SocketioConnection(self._createId(), socket, self);

            if (self.connectionCallback) {
                self.connectionCallback(c);
            }

            self.addConnection(c);
        };

        // Plain web requests: socket.io answers its own and passes on the rest.
        this._protoServer = protocol.createServer(app, (req, res) => {
            if (this._answerStatus(req, res)) return;
            if (this.httpCallback && this.httpCallback(req, res, clientAddress(req, config.trusted_proxies))) return;
            res.writeHead(404);
            res.end();
        });
        // A failed listen (most often EADDRINUSE: an earlier instance is
        // still running) stops the process with a clear message.
        this._protoServer.on('error', (err) => {
            if (this._protoServer.listening) {
                console.error('WebsocketServer :' + config.port + ' error: ' + err.message);
                return;
            }
            console.error(
                'FATAL: cannot listen on ' + config.ip + ':' + config.port + ' -- ' +
                    (err.code === 'EADDRINUSE'
                        ? 'the port is already in use. Is another instance of this server still running? Stop it (or wait for it to finish shutting down) and start again.'
                        : err.message)
            );
            process.exit(1);
        });
        this._protoServer.listen(config.port, config.ip, () => {
            console.info('Server (only) is listening on port ' + config.port);
        });

        // Optional IP allowlist (config.allowed_ips, an array). Checked in
        // socket.io's allowRequest hook, i.e. during the HTTP handshake,
        // before a connection is accepted or any message is processed.
        // Missing/empty = allow every address. Only the socket's own remote
        // address is trusted -- never X-Forwarded-For, which a client can set
        // to anything (so don't use this behind a reverse proxy as-is).
        const allowedIps = Array.isArray(config.allowed_ips)
            ? new Set(config.allowed_ips.map(normalizeIp).filter(Boolean))
            : null;
        const allowRequest =
            allowedIps && allowedIps.size > 0
                ? (req, callback) => {
                      const ip = normalizeIp(req.socket && req.socket.remoteAddress);
                      if (allowedIps.has(ip)) return callback(null, true);
                      console.warn(
                          'WebsocketServer :' + config.port +
                              ' refused connection from ' + ip + ' (not in allowed IP list)'
                      );
                      callback('forbidden', false);
                  }
                : undefined;

        if (!wsConfig.IoServer)
            throw new Error(
                'WebsocketServer: call configureWs({ IoServer }) first (see wsconfig.js)'
            );
        this._ioServer = new wsConfig.IoServer(this._protoServer, {
            cors: { origin: '*' },
            ...(allowRequest ? { allowRequest } : {}),
            // The userserver's internal gameserver listener raises it (see its
            // app/bootstrap.js) since it carries full player saves.
            maxHttpBufferSize: config.max_http_buffer_size || MESSAGE_MAX,
            ...(config.pingInterval ? { pingInterval: config.pingInterval } : {}),
            ...(config.pingTimeout ? { pingTimeout: config.pingTimeout } : {})
        });

        this._ioServer.on('connection', client_connect);
        // SECURITY: there are only so many connection ids, and every open connection
        // costs memory. Counted on the connection below socket.io's, which a client
        // can open without ever going further.
        const limit = new ConnectionLimit(config.max_connections_per_ip);
        this._ioServer.engine.on('connection', (raw) => {
            // (this is socket.conn: where the rest of the server looks it up)
            if (raw.request) raw.remoteAddress = clientAddress(raw.request, config.trusted_proxies);
            const leave = limit.enter(raw.remoteAddress);
            if (leave) {
                raw.on('close', leave);
                return;
            }
            console.warn(
                'WebsocketServer :' + config.port + ' refused connection from ' +
                    raw.remoteAddress + ' (it has ' + limit.max + ' open already)'
            );
            raw.close(true);
        });
        this._ioServer.on('connect_error', (err) => {
            console.error(err);
        });

        this.onClose(() => {
            this._protoServer.close();
        });
    }

    // Whether a message is to be handled: not if it has arrived before. A sender that
    // sends messages again when its connection drops
    // (gameserver/js/ws/userconnection.js) gives each an id, "<sender>:<number>", and
    // waits for ack(). Only on a listener with "confirm_messages": the players' keeps
    // nothing for anyone.
    confirm(id, ack) {
        if (!this._received || typeof id !== 'string' || typeof ack !== 'function') return true;
        ack();
        const sender = id.slice(0, id.lastIndexOf(':'));
        let ids = this._received.get(sender);
        if (!ids) {
            if (this._received.size >= SENDERS_MAX) this._received.delete(this._received.keys().next().value);
            this._received.set(sender, (ids = new Set()));
        }
        if (ids.has(id)) return false;
        ids.add(id);
        if (ids.size > RECEIVED_MAX) ids.delete(ids.values().next().value);
        return true;
    }

    _createId() {
        // Goes round the range again, skipping ids still in use: a player's
        // entity id is their connection's id, and the packet checks have a
        // limit for it.
        const size = ENTITY_ID_MAX - CONNECTION_ID_MIN + 1;
        for (let i = 0; i < size; i++) {
            const id = CONNECTION_ID_MIN + this._counter;
            this._counter = (this._counter + 1) % size;
            if (!this._connections[id]) return id;
        }
        throw new Error('WebsocketServer: no free connection id');
    }

    broadcast(message) {
        this.forEachConnection((connection) => {
            connection.send(message);
        });
    }

    // callback(req, res, address): answers a web request that isn't socket.io's, sent
    // from `address`, or returns false (it is then a 404).
    onHttpRequest(callback) {
        this.httpCallback = callback;
    }

    // statusCallback(): the JSON text that GET /status answers with, for the
    // hosting status check. Without one it's a 404.
    onRequestStatus(statusCallback) {
        this.statusCallback = statusCallback;
    }

    // Whether the request was for the status.
    _answerStatus(req, res) {
        if (!this.statusCallback || req.url.split('?', 1)[0] !== '/status') return false;
        if (req.method !== 'GET' && req.method !== 'HEAD') return false;
        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
        });
        res.end(this.statusCallback());
        return true;
    }
}
