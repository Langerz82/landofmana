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

// Admin commands that add and remove spawn areas: /addarea and /delarea.
// Mixed into AdminCommands (packets/admincommands.js).

import { levelString } from '../../map/mapgroup.js';
import { G_TILESIZE } from '../../core/constants.js';
import { Types } from '../../core/common.js';
import MobData from '../../data/mobdata.js';
import NodeData from '../../data/nodedata.js';
import { ADDAREA_USAGE, DELAREA_USAGE, parseArgs } from './adminutil.js';

const MAX_AREA_TILES = 512;

const MAX_AREA_COUNT = 500;

const AREA_ENTITY_TYPES = {
    node: 'NODE',
    mob: 'MOB',
    npcmove: 'NPCMOVE',
    npc: 'NPCMOVE',
    npcstatic: 'NPCSTATIC',
    block: 'BLOCK'
};

// One chat line with an area's id and every field it was saved with, the
// position also in tiles: "mob area id 3: tiles 45,37 10x6 | count=10 ...".
function describeArea(kind, a) {
    const t = (v) => Math.floor(v / G_TILESIZE);
    const tw = Math.round(a.w / G_TILESIZE);
    const th = Math.round(a.h / G_TILESIZE);
    const left = a.elipse ? t(a.x - a.w / 2) : t(a.x);
    const top = a.elipse ? t(a.y - a.h / 2) : t(a.y);
    const typeName =
        kind === 'entity'
            ? Object.keys(Types.EntityTypes).find((k) => Types.EntityTypes[k] === a.type)
            : null;
    const fields = [];
    for (const [k, v] of Object.entries(a)) {
        if (['id', 'admin', 'x', 'y', 'w', 'h', 'elipse'].includes(k)) continue;
        if (v === '' || v === null || v === undefined) continue;
        fields.push(k + '=' + (k === 'type' && typeName ? typeName.toLowerCase() : v));
    }
    return (
        kind + ' area id ' + a.id + ': tiles ' + left + ',' + top + ' to ' + (left + tw - 1) + ',' + (top + th - 1) +
        ' (' + tw + 'x' + th + (a.elipse ? ' ellipse' : '') + '), px x=' + a.x + ' y=' + a.y + ' w=' + a.w + ' h=' + a.h +
        (fields.length ? ' | ' + fields.join(' ') : '') + (a.admin ? ' [admin]' : ' [Tiled map]')
    );
}

export default class AreaCommands {
    handleAddArea(args) {
        const p = this.player;
        const map = p.map;
        if (!map || !map.entities) {
            this.reply('You are not on a map.');
            return;
        }
        const parsed = parseArgs(args);
        if (parsed.error) return this.reply(parsed.error);
        const pos = parsed.positional;
        const opts = {};
        for (const [k, v] of parsed.options) opts[k.toLowerCase()] = v;
        const int = (v) => (/^\d+$/.test(String(v)) ? parseInt(v, 10) : NaN);
        const csv = (v) => /^\d+(,\d+)*$/.test(String(v));

        const kind = String(pos[0] || '').toLowerCase();
        if (kind !== 'mob' && kind !== 'entity') return this.reply(ADDAREA_USAGE);
        const w = int(pos[1]);
        const h = int(pos[2]);
        if (!(w >= 1 && w <= MAX_AREA_TILES && h >= 1 && h <= MAX_AREA_TILES))
            return this.reply('Width and height are in tiles, 1-' + MAX_AREA_TILES + '. ' + ADDAREA_USAGE);
        const anchor = String(opts.anchor || 'center').toLowerCase().replace(/[-_ ]/g, '');
        if (anchor !== 'center' && anchor !== 'topleft')
            return this.reply('anchor must be center or topleft.');
        const elipse = ['1', 'true', 'yes', 'on'].includes(String(opts.elipse || opts.ellipse || '').toLowerCase());

        // The player's tile, then the area's top-left tile.
        const gx = Math.floor(p.x / G_TILESIZE);
        const gy = Math.floor(p.y / G_TILESIZE);
        const left = anchor === 'center' ? gx - Math.floor(w / 2) : gx;
        const top = anchor === 'center' ? gy - Math.floor(h / 2) : gy;
        if (left < 0 || top < 0 || left + w > map.width || top + h > map.height)
            return this.reply(
                'That area (tiles ' + left + ',' + top + ' to ' + (left + w - 1) + ',' + (top + h - 1) +
                    ') goes off the map (' + map.width + 'x' + map.height + ').'
            );
        // Saved in pixels, like the converter writes them: an ellipse's x/y is
        // its centre (area/area.js), a rectangle's its top-left.
        const pw = w * G_TILESIZE;
        const ph = h * G_TILESIZE;
        const area = {
            x: elipse ? left * G_TILESIZE + pw / 2 : left * G_TILESIZE,
            y: elipse ? top * G_TILESIZE + ph / 2 : top * G_TILESIZE,
            w: pw,
            h: ph
        };
        if (elipse) area.elipse = 1;

        let what;
        if (kind === 'mob') {
            if (opts.count === undefined || opts.include === undefined || opts.include === '')
                return this.reply('count=N and include= (mob kind ids, e.g. include=1,5) are required. ' + ADDAREA_USAGE);
            const count = int(opts.count);
            // level=10 or level=10-12 (like a map's mob area "level"), or min=
            // / max=
            let min = opts.min !== undefined ? int(opts.min) : 1;
            let max = opts.max !== undefined ? int(opts.max) : min;
            if (opts.level !== undefined && opts.level !== '') {
                const m = /^(\d+)(?:-(\d+))?$/.exec(String(opts.level).trim());
                if (!m) return this.reply('level= must be a level or a range, e.g. level=10 or level=10-12.');
                min = int(m[1]); max = m[2] !== undefined ? int(m[2]) : min;
                if (max < min) [min, max] = [max, min];
            }
            if (!(count >= 1 && count <= MAX_AREA_COUNT)) return this.reply('count must be 1-' + MAX_AREA_COUNT + '.');
            if (!(min >= 1 && max >= min && max <= 999)) return this.reply('min/max must be levels 1-999, min <= max.');
            // a mob area spawns its include kinds (or, without one, the mobs of its levels)
            if (opts.exclude !== undefined || opts.definite !== undefined)
                return this.reply('exclude= and definite= are gone: list the kinds to spawn with include=. ' + ADDAREA_USAGE);
            for (const k of ['include']) {
                if (opts[k] !== undefined && opts[k] !== '' && !csv(opts[k]))
                    return this.reply(k + '= must be mob kind ids, e.g. ' + k + '=1,5');
                if (opts[k]) {
                    const bad = opts[k].split(',').filter((id) => !MobData.Kinds[id]);
                    if (bad.length) return this.reply('No mob with kind id ' + bad.join(', ') + ' (' + k + '=).');
                }
            }
            if (opts.weight !== undefined)
                return this.reply('weight= is now levelweight= (one per level), e.g. levelweight=4,2,1. ' + ADDAREA_USAGE);
            // kindweight: one per include kind; levelweight: one per level -- 1 each by default, like the
            // map converter (tools/maps/converter/_processmap.js)
            const kinds = opts.include.split(',').length, levels = max - min + 1;
            for (const [k, n, what] of [['kindweight', kinds, 'include kind (' + opts.include + ')'], ['levelweight', levels, 'level ' + min + '-' + max]]) {
                if (opts[k] === undefined || opts[k] === '') continue;
                if (!csv(opts[k])) return this.reply(k + '= must be numbers, e.g. ' + k + '=2,1');
                if (opts[k].split(',').length !== n) return this.reply(k + '= needs one number per ' + what + ': ' + n + '.');
            }
            const bonus = opts.bonus !== undefined ? Number(opts.bonus) : 1;
            if (!(bonus > 0 && bonus <= 100)) return this.reply('bonus (drop multiplier) must be above 0 and at most 100.');
            const boss = opts.boss !== undefined ? int(opts.boss) : 0;
            if (opts.boss !== undefined && !(boss >= 2 && boss <= 100)) return this.reply('boss must be 2-100.');
            // seconds, as "spawnDelay" in entityarea.json / entity.json (map.js initMobAreas)
            const spawnDelay = opts.spawndelay !== undefined ? int(opts.spawndelay) : 0;
            if (opts.spawndelay !== undefined && !(spawnDelay >= 1))
                return this.reply('spawndelay must be a whole number of seconds above 0, e.g. spawndelay=300.');
            // as entityarea.json keeps them: the levels as "level" ("35" or "35-36"), and nothing that
            // is empty or the server's default (no include, bonusDrop 1)
            Object.assign(area, { count, level: levelString(min, max) });
            if (opts.include) area.include = opts.include;
            if (bonus !== 1) area.bonusDrop = bonus;
            // only when given: the server gives every level and include kind 1 by default (area/mobarea.js)
            if (opts.levelweight) area.levelWeight = opts.levelweight;
            if (opts.kindweight) area.kindWeight = opts.kindweight;
            if (boss) area.boss = boss;
            if (spawnDelay) area.spawnDelay = spawnDelay;
            what = count + ' mobs, level ' + (min === max ? min : min + '-' + max) +
                (area.include ? ', kinds ' + area.include : '') +
                (spawnDelay ? ', respawn ' + spawnDelay + 's' : '');
        } else {
            const typeName = AREA_ENTITY_TYPES[String(opts.type || 'node').toLowerCase()];
            if (!typeName) return this.reply('type must be one of ' + Object.keys(AREA_ENTITY_TYPES).join(', ') + '.');
            const ekind = int(opts.kind);
            const count = int(opts.count);
            if (!(ekind >= 0)) return this.reply('kind=N (the entity kind id) is required. ' + ADDAREA_USAGE);
            if (!(count >= 1 && count <= MAX_AREA_COUNT)) return this.reply('count=N (1-' + MAX_AREA_COUNT + ') is required.');
            if (typeName === 'MOB' && !MobData.Kinds[ekind]) return this.reply('No mob with kind id ' + ekind + '.');
            if (typeName === 'NODE' && !NodeData.isNode(ekind)) return this.reply('No node with kind id ' + ekind + '.');
            area.type = Types.EntityTypes[typeName];
            area.kind = ekind;
            area.count = count;
            if (opts.level !== undefined) {
                const level = int(opts.level);
                if (!(level >= 1 && level <= 999)) return this.reply('level must be 1-999.');
                area.level = level;
            }
            if (opts.name) area.name = String(opts.name).slice(0, 32);
            if (opts.weapon) area.weaponType = String(opts.weapon);
            if (opts.sprite) area.spriteName = String(opts.sprite);
            for (const [o, f] of [['durability', 'durability'], ['durabilitymax', 'durabilityMax']]) {
                if (opts[o] === undefined) continue;
                const v = int(opts[o]);
                if (!(v >= 1)) return this.reply(o + ' must be a whole number above 0.');
                area[f] = v;
            }
            const apart = opts.apart !== undefined ? int(opts.apart) : 0;
            if (!(apart >= 0 && apart <= 50)) return this.reply('apart must be 0-50 tiles.');
            area.distanceApart = apart;
            what = count + ' ' + typeName.toLowerCase() + ' kind ' + ekind + (area.level ? ' level ' + area.level : '');
        }

        const saved = map.addAdminArea(kind, area);
        if (!saved)
            return this.reply("Nothing added: this map's entityarea.json can't be read, so it can't be saved. Fix the file first.");
        this.reply(
            'Added ' + kind + ' area id ' + saved.id + ' (' + what + ') -- ' + w + 'x' + h + ' tiles' +
                (elipse ? ' ellipse' : '') + ' from ' + left + ',' + top + ' to ' + (left + w - 1) + ',' + (top + h - 1) +
                ' (you are at ' + gx + ',' + gy + ', ' + anchor + '). Saved to entityarea.json.'
        );
        this.reply(describeArea(kind, saved));
    }
    // "/delarea mob|entity <id>": despawns the area's entities and removes it
    // from the map and from entityarea.json (map.removeArea). With no id,
    // lists the areas of that kind you are standing in.
    handleDelArea(args) {
        const p = this.player;
        const map = p.map;
        if (!map || !map.entities) return this.reply('You are not on a map.');
        const store = this.store();
        const parts = String(args || '').trim().split(/\s+/).filter(Boolean);
        const kind = String(parts[0] || '').toLowerCase();
        if ((kind !== 'mob' && kind !== 'entity') || parts.length > 2) return this.reply(DELAREA_USAGE);
        const live = kind === 'mob' ? map.mobAreas : map.entityAreas;

        if (parts.length === 1) {
            const here = live.filter((a) => a.contains(p.x, p.y));
            if (!here.length) return this.reply('You are not standing in any ' + kind + ' area. ' + DELAREA_USAGE);
            for (const a of here)
                this.reply(
                    kind + ' area id ' + a.id + ': tiles ' +
                        Math.floor((a.elipse ? a.x - a.width / 2 : a.x) / G_TILESIZE) + ',' +
                        Math.floor((a.elipse ? a.y - a.height / 2 : a.y) / G_TILESIZE) +
                        ' ' + Math.round(a.width / G_TILESIZE) + 'x' + Math.round(a.height / G_TILESIZE) +
                        (a.elipse ? ' ellipse' : '') + ', ' + a.entities.length + ' entities'
                );
            return;
        }

        if (!/^\d+$/.test(parts[1])) return this.reply(DELAREA_USAGE);
        const id = parseInt(parts[1], 10);
        const res = map.removeArea(kind, id);
        if (!res) return this.reply('No ' + kind + ' area with id ' + id + ' on this map.');
        for (const e of res.entities) store._despawn(e);
        this.reply(
            'Removed ' + kind + ' area id ' + id + ': ' + res.entities.length + ' entities despawned' +
                (res.saved ? ', removed from entityarea.json.' : ' (it was not in entityarea.json).') +
                (res.saved && !res.saved.admin ? ' It came from the Tiled map, so it comes back the next time the map is converted.' : '')
        );
        if (res.saved) this.reply(describeArea(kind, res.saved));
    }
}
