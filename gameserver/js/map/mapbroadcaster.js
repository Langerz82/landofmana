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

// Split out of map/mapentities.js -- the per-player outgoing packet queue
// (`packets`) and everything that reads/writes it: the 16ms flush
// (processPackets), and the three ways game code enqueues an outgoing
// message (sendToPlayer/sendBroadcast/sendNeighbours). Needs a
// back-reference to the owning MapEntities (`this.me`) for two things it
// doesn't own itself: getPlayerAround() (sendNeighbours' recipient list) and
// getEntityById()/server (processPackets' connection lookup). Nothing
// outside mapentities.js touches `packets`/`maxPackets` directly (confirmed:
// no external `entities.packets`/`entities.maxPackets` access anywhere in
// the codebase), so those stay fully private here; MapEntities keeps its
// existing processPackets/sendToPlayer/sendBroadcast/sendNeighbours method
// names as one-line delegates, so no external call site changes.
// A queue only empties while its player is in the map (mapStatus 2), so a client
// that never confirmed a map change let its queue grow for as long as it liked.
const MAX_QUEUED_PACKETS = 10000;

class MapBroadcaster {
    constructor(mapEntities) {
        this.me = mapEntities;
        this.maxPackets = 10;

        this.packets = new Map();
    }

    registerPlayer(id) {
        this.packets.set(id, []);
    }

    _push(id, queue, message) {
        if (queue.length >= MAX_QUEUED_PACKETS) {
            if (queue.overflowed) return;
            queue.overflowed = true;
            const conn = this.me.server.socket.getConnection(id);
            console.warn('MapBroadcaster: player ' + id + ' is not taking packets -- disconnecting.');
            // Not from inside whatever is sending this.
            if (conn) setImmediate(() => conn.disconnect());
            return;
        }
        queue.push(message);
    }

    unregisterPlayer(id) {
        this.packets.delete(id);
    }

    processPackets() {
        const self = this;

        for (const [id, packet] of this.packets) {
            const len = packet.length;
            if (len > 0) {
                const player = self.me.getEntityById(id);
                let conn = self.me.server.socket.getConnection(id);
                if (
                    player &&
                    player.map &&
                    player.mapStatus >= 2 &&
                    conn !== null &&
                    typeof conn !== 'undefined'
                ) {
                    const packets = [];
                    for (let i = 0; i < self.maxPackets; ++i) {
                        if (packet.length === 0) break;
                        packets.push(packet.shift());
                    }
                    conn.send(packets);
                } else {
                    conn = null;
                }
            }
        }
    }

    sendToPlayer(player, message) {
        if (!message) return;

        if (player) {
            const queue = this.packets.get(player.id);
            if (queue) this._push(player.id, queue, message.serialize());
        }
    }

    sendBroadcast(message, ignoredPlayer) {
        if (!message) return;

        const serialized = message.serialize();
        for (const [id, packet] of this.packets) {
            if (id !== ignoredPlayer) this._push(id, packet, serialized);
        }
    }

    sendNeighbours(entity, message, ignoredPlayer, areaLength) {
        const self = this;
        areaLength = areaLength || 64;
        const players = self.me.getPlayerAround(entity, areaLength);
        players.push(entity);

        const serialized = message.serialize();

        for (const player of players) {
            const queue = self.packets.get(player.id);
            if (queue && (!ignoredPlayer || player !== ignoredPlayer)) {
                this._push(player.id, queue, serialized);
            }
        }
    }
}

export default MapBroadcaster;
