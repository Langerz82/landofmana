// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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

// A small world for tests: a real World object (without its map loading), one
// empty 40x40 map with real entities, and real players on fake connections.

import '../../js/data/data.js';
import { withDefaults } from '../../js/app/config.js';
import { hashes, recentEntries, setMainConfig } from '../../js/core/context.js';
import GameMap from '../../js/map/map.js';
import MapEntities from '../../js/map/mapentities.js';
import World from '../../js/world/worldserver.js';
import OnlinePlayers from '../../js/world/onlineplayers.js';
import LeftPlayers from '../../js/world/leftplayers.js';
import PartyManager from '../../js/world/partymanager.js';
import GuildManager from '../../js/world/guildmanager.js';
import LootManager from '../../js/world/lootmanager.js';
import TaskHandler from '../../js/world/taskhandler.js';
import Auction from '../../js/world/auction.js';
import Looks from '../../js/world/looks.js';
import PlayerCallback from '../../js/callbacks/playercallback.js';
import UserServerLink from '../../js/user/userserverlink.js';
import PlayerConnection from '../../js/user/playerconnection.js';

const SIZE = 40; // tiles

export function makeMap(world, index = 0) {
    const map = Object.assign(Object.create(GameMap.prototype), {
        id: index, index, name: 'map' + index, groupName: 'map' + index, baseIndex: index,
        offsetX: 0, offsetY: 0, width: SIZE, height: SIZE, world, doors: [],
        isReady: true, isLoaded: true, tilesize: 16, startingAreas: [],
        grid: Array.from({ length: SIZE }, () => new Uint8Array(SIZE))
    });
    map.entities = new MapEntities(index, world, map);
    map.entities.mapready();
    return map;
}

export function makeWorld(t, mapCount = 1) {
    for (const level of ['log', 'info', 'warn', 'error', 'debug']) t.mock.method(console, level, () => {});
    setMainConfig(withDefaults({ address: '127.0.0.1', port: 1342 }));
    t.after(() => {
        hashes.clear();
        recentEntries.clear();
    });
    const world = Object.create(World.prototype);
    const conns = new Map();
    Object.assign(world, {
        players: new OnlinePlayers(), left: new LeftPlayers(), maxPlayers: 100, startMapIndex: 0,
        socket: { getConnection: (id) => conns.get(id) },
        ban: { isUserBanned: () => false },
        taskHandler: new TaskHandler(),
        playerCallback: new PlayerCallback()
    });
    world.party = new PartyManager(world);
    world.guilds = new GuildManager(world);
    world.loot = new LootManager(world);
    world.auction = new Auction(world);
    world.looks = new Looks();
    world.maps = [];
    for (let i = 0; i < mapCount; i++) world.maps.push(makeMap(world, i));
    const userServer = new UserServerLink({}, {}, world);
    world.userServer = userServer;
    // What the userserver would get.
    const sent = [];
    userServer.connection = { id: 99999, send: (m) => sent.push(JSON.parse(JSON.stringify(m))) };
    world.guilds.load('');
    world.looks.load([]);

    let nextId = 50000;
    const key = () => String(nextId).repeat(13);

    // The userserver's data for a character; `parts` replaces some of it.
    const load = (name, parts = {}) => {
        const k = parts.key || key();
        const names = ['base', 'attack', 'defense', 'move', 'sword', 'bow', 'hammer', 'axe', 'logging', 'mining'];
        const info = {
            name, map: { mapIndex: 0, x: 168, y: 168, orientation: 2 },
            stats: { attack: 2, defense: 2, health: 2, luck: 2, free: 0 },
            exps: Object.fromEntries(names.map((n) => [n, 0])), gold: 0, bankGold: 0, skills: [0],
            pStats: { pvpKills: 0, pvpDeaths: 0 },
            sprites: { armor: 77, weapon: 0, archerArmor: 151, archerWeapon: 50 },
            colors: [0, 0], shortcuts: {}, completeQuests: {}, ...parts.info
        };
        const username = parts.username || name.toLowerCase();
        userServer.handleLoadPlayerData([
            name,
            [[username, k, 'gems' in parts ? parts.gems : 0, '', 0], info, [], [], parts.inventory || [], [], []]
        ]);
        return k;
    };

    // Loads and logs in a character, standing on tile (10, 10).
    const join = (name, parts) => {
        const k = load(name, parts);
        const conn = {
            id: nextId++, isClosed: false, got: [],
            listen(fn) { this.receive = fn; },
            onClose(fn) { this.closed = fn; },
            send(m) { this.got.push(m); },
            sendUTF8() {},
            disconnect() { this.gone = true; },
            close() { this.gone = true; }
        };
        conns.set(conn.id, conn);
        conn.playerConnection = new PlayerConnection(userServer, conn);
        conn.playerConnection.handleLoginPlayer([name, k]);
        const p = world.players.getByUsername(name.toLowerCase());
        p.mapStatus = 2;
        p.setPosition(168, 168);
        p.setMoveAnchor(p.x, p.y);
        // The connection is lost, as SocketioConnection does it.
        conn.lose = (reason = 'transport close') => {
            conn.isClosed = true;
            conn.closeReason = reason;
            conn.closed();
        };
        // ...and the wait in the world (net/linger.js) is over.
        conn.drop = () => {
            conn.lose();
            p.packetHandler.exitWorld();
        };
        return p;
    };
    return { world, map: world.maps[0], sent, load, join };
}
