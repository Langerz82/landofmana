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

// The abstract sServer/Connection base classes shared by every concrete
// transport (WebsocketServer/SocketioConnection here, and the gameserver's
// outbound UserConnection to the userserver).

import zlib from 'zlib';
import { wsConfig } from './wsconfig.js';

// JSON.parse on incoming data, without letting one malformed payload throw
// inside the socket 'message' event.
function safeJsonParse(raw, onError) {
    try {
        return JSON.parse(raw);
    } catch (e) {
        onError(e);
        return undefined;
    }
}

// A connection that keeps sending undecodable packets is closed after this
// many: each one is logged in full (reject.log), and a single client could fill
// the disk.
const MAX_MALFORMED_PER_CONNECTION = 5;

// How long close() waits after the last message before it closes the socket.
// Godot's WebSocketPeer drops messages it hasn't read yet when the close reaches
// it in the same frame, so the player never saw why they were disconnected.
const CLOSE_DELAY_MS = 250;

// Why a connection is closed may quote the packet that was refused, and that can be
// 1 MB.
const MAX_LOGGED_REASON_CHARS = 1000;

function reportMalformed(info) {
    if (wsConfig.onMalformed) {
        wsConfig.onMalformed(info);
        return;
    }
    console.warn(
        'Dropping malformed ' +
            (info.compressed ? 'compressed ' : '') +
            'message' +
            info.addrSuffix +
            ': ' +
            info.error.message
    );
}

/**
 * Abstract Server and Connection classes
 */
export class sServer {
    constructor() {}

    start() {
        if (this.startCallback) this.startCallback(this);
    }

    onStart(callback) {
        this.startCallback = callback;
    }

    onConnect(callback) {
        this.connectionCallback = callback;
    }

    // Called with the Connection after one closes (SocketioConnection's
    // 'disconnect' handler), after that connection's own onClose callback.
    onDisconnect(callback) {
        this.disconnectionCallback = callback;
    }

    onError(callback) {
        this.errorCallback = callback;
    }

    broadcast(message) {
        throw new Error('Not implemented');
    }

    forEachConnection(callback) {
        for (const [id, connection] of Object.entries(this._connections)) {
            callback(connection, id, this._connections);
        }
    }

    addConnection(connection) {
        this._connections[connection.id] = connection;
    }

    removeConnection(id) {
        delete this._connections[id];
    }

    getConnection(id) {
        return this._connections[id];
    }

    onClose(callback) {
        this._close_callback = callback;
    }

    close() {
        if (this._close_callback) this._close_callback(this);
    }
}

export class Connection {
    constructor(id, connection, server) {
        this._connection = connection;
        this._server = server;
        this.id = id;
        // Set once the peer has gone (SocketioConnection).
        this.isClosed = false;
        this.closeReason = null;
        // Set by close(): nothing more is read from the peer.
        this.isClosing = false;
        // Cap on how large a '2'-flagged (gzip) message may decompress to --
        // without it a ~1 MB packet could inflate to around 1 GB and take the
        // server down. Client packets are tiny; the userserver raises this
        // for its gameserver link (app/connections.js).
        this.maxInflateBytes = 256 * 1024;
    }

    onClose(callback) {
        this.closeCallback = callback;
    }

    listen(callback) {
        this.listenCallback = callback;
    }

    broadcast(message) {
        throw new Error('Not implemented');
    }

    // Wire format: one flag character, then the payload. '1' = JSON text,
    // '2' = base64(gzip(JSON)).
    //
    // Messages are decoded and handed to listenCallback strictly in arrival
    // order: gunzip is asynchronous, so without the _recvQueue chain a large
    // (compressed) packet could be dispatched after a small one that arrived
    // later.
    _decodeAndDispatch(msg) {
        // socket.io delivers whatever type the peer emitted (object, number,
        // binary), not only strings.
        if (typeof msg !== 'string' || msg.length === 0) return;
        if (this.isClosing) return;
        const flag = msg.charAt(0);
        // A compressed packet is logged after it's decompressed (below), so
        // the log redaction (redact.js), which works on readable text, sees
        // it.
        if (flag !== '2' && wsConfig.isDebug()) console.info('m=' + msg);
        const addr =
            this._connection && this._connection.conn
                ? this._connection.conn.remoteAddress
                : undefined;
        const addrSuffix = addr ? ' from ' + addr : '';
        const bison = wsConfig.bison;

        // Contains whatever a listener throws. Every later message waits on
        // this one's promise, so an error that got out -- also from inside the
        // gunzip callback -- would leave the connection open but deaf (for a
        // gameserver's link: no more logins or saves for that whole world).
        const deliver = (parsed) => {
            // (closing: it was still queued when close() was called)
            if (!this.listenCallback || this.isClosing) return;
            // Every message is an array; the listeners count on it.
            if (!Array.isArray(parsed)) {
                malformed({
                    compressed: flag === '2',
                    addr,
                    addrSuffix,
                    error: new Error('not a message array'),
                    raw: String(JSON.stringify(parsed)).slice(0, 200)
                });
                return;
            }
            try {
                this.listenCallback(parsed);
            } catch (err) {
                console.error(
                    this.constructor.name + ': listener threw' + addrSuffix + ': ' +
                        ((err && err.stack) || err)
                );
            }
        };
        const malformed = (info) => {
            this._malformedCount = (this._malformedCount || 0) + 1;
            if (this._malformedCount > MAX_MALFORMED_PER_CONNECTION) return;
            reportMalformed(info);
            if (this._malformedCount === MAX_MALFORMED_PER_CONNECTION) {
                try {
                    this.close('too many malformed packets');
                } catch (e) {
                    /* already closing */
                }
            }
        };

        this._recvQueue = (this._recvQueue || Promise.resolve()).then(
            () =>
                new Promise((resolve) => {
                    if (flag === '2') {
                        const buffer = Buffer.from(msg.substr(1), 'base64');
                        zlib.gunzip(
                            buffer,
                            { maxOutputLength: this.maxInflateBytes },
                            (err, decompressed) => {
                                if (err) {
                                    // Counted like any other undecodable
                                    // packet.
                                    malformed({
                                        compressed: true,
                                        addr,
                                        addrSuffix,
                                        error: err,
                                        raw: ''
                                    });
                                    resolve();
                                    return;
                                }
                                if (!bison && wsConfig.isDebug())
                                    console.info('m=' + String(decompressed));
                                try {
                                    if (this.listenCallback) {
                                        if (bison) {
                                            deliver(bison.decode(decompressed));
                                        } else {
                                            const parsed = safeJsonParse(decompressed, (e) =>
                                                malformed({
                                                    compressed: true,
                                                    addr,
                                                    addrSuffix,
                                                    error: e,
                                                    raw: String(decompressed)
                                                })
                                            );
                                            if (parsed !== undefined) deliver(parsed);
                                        }
                                    }
                                } finally {
                                    resolve();
                                }
                            }
                        );
                    } else {
                        try {
                            if (this.listenCallback) {
                                const payload = msg.substr(1);
                                if (bison) {
                                    deliver(bison.decode(payload));
                                } else {
                                    const parsed = safeJsonParse(payload, (e) =>
                                        malformed({
                                            compressed: false,
                                            addr,
                                            addrSuffix,
                                            error: e,
                                            raw: payload
                                        })
                                    );
                                    if (parsed !== undefined) deliver(parsed);
                                }
                            }
                        } finally {
                            resolve();
                        }
                    }
                })
        );
    }

    // Encodes and sends one message. Messages of 2048+ characters are
    // gzipped (asynchronously); _sendQueue keeps every message going out in
    // the order send() was called.
    send(message) {
        if (wsConfig.isDebug()) console.info('send=' + message);
        const bison = wsConfig.bison;

        let data;
        try {
            data = bison ? bison.encode(message) : JSON.stringify(message);
        } catch (err) {
            console.error(
                this.constructor.name +
                    '.send - failed to encode outgoing message (type=' +
                    (Array.isArray(message) ? message[0] : typeof message) +
                    '), discarding packet: ' +
                    err.message
            );
            return;
        }

        this._sendQueue = (this._sendQueue || Promise.resolve()).then(
            () =>
                new Promise((resolve) => {
                    if (data.length >= 2048) {
                        zlib.gzip(data, { level: 1 }, (err, buffer) => {
                            if (err) {
                                console.error(
                                    this.constructor.name +
                                        '.send - gzip failed: ' +
                                        err
                                );
                                resolve();
                                return;
                            }
                            this.sendUTF8('2' + buffer.toString('base64'));
                            resolve();
                        });
                    } else {
                        this.sendUTF8('1' + data);
                        resolve();
                    }
                })
        );
    }

    sendUTF8(data) {
        throw new Error('Not implemented');
    }

    // Runs fn once every message already passed to send() has gone out. send()
    // goes through _sendQueue, so it never writes in the same tick: a message
    // sent just before closing ("loggedin", "ban", "servererror",
    // USER_BANNED...) would otherwise be lost, and the client would only see a
    // bare disconnect.
    _afterSends(fn) {
        if (this._sendQueue) this._sendQueue.then(fn);
        else fn();
    }

    // Closes the connection shortly after the messages already sent
    // (CLOSE_DELAY_MS). Until then nothing the peer sends is handled, so the delay
    // doesn't give it e.g. more login attempts.
    close(logError) {
        if (this.isClosing) return;
        this.isClosing = true;
        console.info(
            'Closing connection to ' +
                this._connection.remoteAddress +
                '. ' +
                String(logError).slice(0, MAX_LOGGED_REASON_CHARS)
        );
        this._afterSends(() => setTimeout(() => this._connection.conn.close(), CLOSE_DELAY_MS));
    }
}
