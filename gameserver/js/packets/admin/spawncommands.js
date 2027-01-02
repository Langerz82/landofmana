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

// Admin commands that place and remove entities: /spawn, /despawn and
// /spawnlist. Mixed into AdminCommands (packets/admincommands.js).

import MapEntityStore, { NODE_WEAPON_TYPES } from '../../map/mapentitystore.js';
import Utils from '../../../shared/server/serverutils.js';
import { G_TILESIZE } from '../../core/constants.js';
import { SPAWN_USAGE, parseArgs } from './adminutil.js';

const LEVEL_TYPES = new Set(['mob', 'node']);

// key= spellings accepted on the command line -> canonical option.
const OPTION_ALIASES = {
    name: 'name',
    n: 'name',
    level: 'level',
    lvl: 'level',
    lv: 'level',
    o: 'orientation',
    orientation: 'orientation',
    dir: 'orientation',
    boss: 'boss',
    spawndelay: 'spawnDelay',
    weapon: 'weaponType'
};

// Letters (any language), digits, spaces and a little punctuation.
const NAME_PATTERN = /^[\p{L}\p{N} _'.-]+$/u;

const DESPAWN_RANGE_TILES = 3;

const SPAWNLIST_RANGE_TILES = 32;

const SPAWNLIST_MAX = 10;

export default class SpawnCommands {
    handleSpawn(args) {
        const parsed = parseArgs(args);
        if (parsed.error) {
            this.reply(parsed.error);
            return;
        }
        const words = parsed.positional;
        if (words.length < 2) {
            this.reply(SPAWN_USAGE);
            return;
        }
        if (words.length > 2) {
            this.reply(
                'Unexpected "' +
                    words.slice(2).join(' ') +
                    '". Optional values go as key=value, e.g. name="Bob" level=10 o=d'
            );
            return;
        }

        const type = MapEntityStore.normalizeType(words[0]);
        if (!type) {
            this.reply(
                'Unknown type "' +
                    words[0] +
                    '". Use one of: ' +
                    MapEntityStore.typeNames.join(', ')
            );
            return;
        }

        if (!/^\d+$/.test(words[1])) {
            this.reply(
                'kindId must be a number, got "' + words[1] + '". ' + SPAWN_USAGE
            );
            return;
        }
        const kind = parseInt(words[1], 10);

        const rec = { type, kind };
        for (const [rawKey, value] of parsed.options) {
            const key = OPTION_ALIASES[rawKey.toLowerCase()];
            if (!key) {
                this.reply(
                    'Unknown option "' +
                        rawKey +
                        '". Options: name=, level=, o= (u/d/l/r), boss= (mob only), spawndelay= (seconds, mob and node), weapon= (node only)'
                );
                return;
            }
            if (key === 'name') {
                // Blank (name="" or name=) means "use the default name".
                if (value === '') continue;
                if (!NAME_PATTERN.test(value)) {
                    this.reply(
                        'Name may only use letters, numbers, spaces and _ \' . -'
                    );
                    return;
                }
                rec.name = value;
            } else if (key === 'level') {
                if (value === '') continue;
                if (!LEVEL_TYPES.has(type)) {
                    this.reply('level= only applies to mob and node.');
                    return;
                }
                if (!/^\d+$/.test(value)) {
                    this.reply('level must be a number, got "' + value + '".');
                    return;
                }
                rec.level = parseInt(value, 10);
            } else if (key === 'orientation') {
                if (value === '') continue;
                const o = MapEntityStore.normalizeOrientation(value);
                if (!o) {
                    this.reply('o must be u, d, l or r (up/down/left/right).');
                    return;
                }
                rec.orientation = o;
            } else if (key === 'boss') {
                if (value === '') continue;
                if (type !== 'mob') {
                    this.reply('boss= only applies to mob.');
                    return;
                }
                const multi = Number(value);
                if (!/^\d+(\.\d+)?$/.test(value) || !(multi > 1)) {
                    this.reply('boss must be a multiplier above 1, e.g. boss=3, got "' + value + '".');
                    return;
                }
                rec.boss = multi;
            } else if (key === 'spawnDelay') {
                // seconds until it comes back after dying / being used up, saved as
                // entity.json "spawnDelay" (map/mapentitystore.js; wins over boss=)
                if (value === '') continue;
                if (!LEVEL_TYPES.has(type)) {
                    this.reply('spawndelay= only applies to mob and node.');
                    return;
                }
                if (!/^\d+$/.test(value) || !(parseInt(value, 10) >= 1)) {
                    this.reply('spawndelay must be a whole number of seconds above 0, e.g. spawndelay=300, got "' + value + '".');
                    return;
                }
                rec.spawnDelay = parseInt(value, 10);
            } else if (key === 'weaponType') {
                if (value === '') continue;
                if (type !== 'node') {
                    this.reply('weapon= only applies to node.');
                    return;
                }
                if (!NODE_WEAPON_TYPES.includes(value.toLowerCase())) {
                    this.reply('weapon must be one of ' + NODE_WEAPON_TYPES.join(', ') + ', got "' + value + '".');
                    return;
                }
                rec.weaponType = value.toLowerCase();
            }
        }

        const p = this.player;
        const store = this.store();
        if (!store) {
            this.reply('You are not on a map that supports spawning.');
            return;
        }

        // The centre of the tile the admin is standing on (an entity's x/y
        // is its centre point), so placed entities line up with the grid.
        const tc = Utils.fixGridPosition(G_TILESIZE, p.x, p.y);
        rec.x = tc.x;
        rec.y = tc.y;

        const res = store.add(rec);
        if (res.error) {
            this.reply('Spawn failed: ' + res.error);
            return;
        }

        const e = res.entity;
        this.reply(
            'Spawned ' +
                type +
                ' kind ' +
                kind +
                (e.name ? ' "' + e.name + '"' : '') +
                (LEVEL_TYPES.has(type) ? ' level ' + e.level : '') +
                (rec.orientation ? ' facing ' + rec.orientation : '') +
                (rec.boss ? ' boss x' + rec.boss : '') +
                (rec.spawnDelay ? ' respawn ' + rec.spawnDelay + 's' : '') +
                (type === 'node' && e.weaponType !== 'any' ? ' weapon ' + e.weaponType : '') +
                ' (entity id ' +
                e.id +
                ') at ' +
                rec.x +
                ',' +
                rec.y +
                ' on ' +
                p.map.name +
                '. Saved.'
        );
    }
    handleDespawn(args) {
        const p = this.player;
        const store = this.store();
        if (!store) {
            this.reply('You are not on a map that supports spawning.');
            return;
        }

        let entity;
        const idArg = args.split(/\s+/)[0];
        if (idArg) {
            if (!/^\d+$/.test(idArg)) {
                this.reply('Usage: /despawn [entityId]');
                return;
            }
            entity = p.map.entities.getEntityById(parseInt(idArg, 10));
            if (!entity || !store.isSaved(entity)) {
                this.reply(
                    'Entity ' + idArg + ' is not an admin-placed entity on this map.'
                );
                return;
            }
        } else {
            entity = store.findNearest(p.x, p.y, DESPAWN_RANGE_TILES);
            if (!entity) {
                this.reply(
                    'No admin-placed entity within ' +
                        DESPAWN_RANGE_TILES +
                        ' tiles. Use /spawnlist to find ids.'
                );
                return;
            }
        }

        const id = entity.id;
        const rec = store.remove(entity);
        this.reply(
            'Removed ' +
                rec.type +
                ' kind ' +
                rec.kind +
                (rec.name ? ' "' + rec.name + '"' : '') +
                ' (entity id ' +
                id +
                '). Saved.'
        );
    }
    handleSpawnList() {
        const p = this.player;
        const store = this.store();
        if (!store || store.count === 0) {
            this.reply('No admin-placed entities on this map.');
            return;
        }

        const range = SPAWNLIST_RANGE_TILES * G_TILESIZE;
        const near = [];
        for (const [id, rec] of store.byEntityId) {
            const e = p.map.entities.getEntityById(id);
            if (!e) continue;
            const d = Math.max(Math.abs(e.x - p.x), Math.abs(e.y - p.y));
            if (d <= range) near.push({ id, rec, d });
        }
        near.sort((a, b) => a.d - b.d);

        this.reply(
            store.count +
                ' placed on ' +
                p.map.name +
                ', ' +
                near.length +
                ' within ' +
                SPAWNLIST_RANGE_TILES +
                ' tiles:'
        );
        for (const { id, rec } of near.slice(0, SPAWNLIST_MAX)) {
            this.reply(
                '#' +
                    id +
                    ' ' +
                    rec.type +
                    ' kind ' +
                    rec.kind +
                    (rec.name ? ' "' + rec.name + '"' : '') +
                    (rec.level ? ' lv ' + rec.level : '') +
                    (rec.boss ? ' boss x' + rec.boss : '') +
                    (rec.spawnDelay ? ' respawn ' + rec.spawnDelay + 's' : '') +
                    (rec.weaponType ? ' weapon ' + rec.weaponType : '') +
                    (rec.orientation ? ' ' + rec.orientation : '') +
                    ' @ ' +
                    rec.x +
                    ',' +
                    rec.y
            );
        }
    }
}
