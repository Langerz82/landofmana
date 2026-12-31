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

// Each player's queue of outgoing packets: the ways game code adds to it
// (sendToPlayer/sendBroadcast/sendNeighbours), and the flush that sends it
// (processPackets). Used through map.entities, which has the same methods.

import { Types } from '../core/common.js';
import { pack } from '../../shared/js/packets.js';

// A queue only empties while its player is in the map (mapStatus 2). A client
// that never confirms a map change is disconnected at this many.
const MAX_QUEUED_PACKETS = 10000;

// Packets about someone or something on one map: worth nothing on another.
const MAP_PACKETS = new Set(
    [
        'WC_SPAWN', 'WC_DESPAWN', 'WC_MOVE', 'WC_MOVEPATH', 'WC_SET_SPRITE', 'WC_BLOCK_MODIFY',
        'WC_DAMAGE', 'WC_CHANGEPOINTS', 'WC_SKILL_CAST', 'WC_SKILLEFFECTS', 'WC_HARVEST', 'WC_SPEECH'
    ].map((name) => Types.Messages[name])
);
// Those of them that still say something about the player themself: [type, id, ...].
const OWN_PACKETS = new Set([Types.Messages.WC_CHANGEPOINTS, Types.Messages.WC_SET_SPRITE]);

// What can't wait in the queue: the change of maps itself, which the queue waits
// for, and why the connection is about to be closed.
const AT_ONCE = new Set([Types.Messages.WC_TELEPORT_MAP, Types.Messages.WC_ERROR]);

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

    // What waits for a player who is leaving for another map and still counts
    // there: their gold, items, quests, chat...
    packetsToKeep(id) {
        return (this.packets.get(id) || []).filter(
            (packet) =>
                packet && (!MAP_PACKETS.has(packet[0]) || (OWN_PACKETS.has(packet[0]) && packet[1] === id))
        );
    }

    addPackets(id, packets) {
        const queue = this.packets.get(id);
        for (const packet of packets) this._push(id, queue, packet);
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
            const packet = pack(message.serialize());
            const queue = this.packets.get(player.id);
            if (AT_ONCE.has(packet[0])) player.connection.send(packet);
            else if (queue) this._push(player.id, queue, packet);
        }
    }

    sendBroadcast(message, ignoredPlayer) {
        if (!message) return;

        const packet = pack(message.serialize());
        for (const [id, queue] of this.packets) {
            if (id !== ignoredPlayer) this._push(id, queue, packet);
        }
    }

    sendNeighbours(entity, message, ignoredPlayer, areaLength) {
        const self = this;
        areaLength = areaLength || 64;
        const players = self.me.getPlayerAround(entity, areaLength);
        players.push(entity);

        const packet = pack(message.serialize());

        for (const player of players) {
            const queue = self.packets.get(player.id);
            if (queue && (!ignoredPlayer || player !== ignoredPlayer)) {
                this._push(player.id, queue, packet);
            }
        }
    }
}

export default MapBroadcaster;
