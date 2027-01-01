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

// shared/test/rules.json: what the rules in shared/js answer in many cases. The
// Godot client can't import shared/js, so it has its own port of them; its
// tests/shared_rules_test.gd checks that the port gives the same answers. Here
// the answers in the file are checked to be shared/js's own.
//
// The file has its own items, mobs and map, so changing shared/data or a map
// doesn't change it. After changing a rule in shared/js:
//     UPDATE=1 node --test test/app/sharedrules.test.js
// and then change the Godot client until its test passes too. That also writes the
// Godot client's copy of the list of what is in each message (shared/js/packets.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import '../helpers/browser.js';

await import('../../js/home.js');
const load = async (path) => (await import('../../' + path)).default;
const Types = await load('shared/js/gametypes.js');
const ItemTypes = await load('shared/js/itemtypes.js');
const Utils = await load('shared/js/utils.js');
const PlayerCombat = await load('shared/js/entity/player/playercombat.js');
const PlayerItems = await load('shared/js/entity/player/playeritems.js');
const EquipmentHandler = await load('js/inventory/equipmenthandler.js');
const Player = await load('js/entity/player/player.js');
const Game = await load('js/game/game.js');
const GameMap = await load('js/map/map.js');
const Pathfinder = await load('js/map/pathfinder.js');
const constants = await import('../../shared/js/constants.js');
const transition = await import('../../shared/js/transition.js');
const { buildItemKinds } = await import('../../shared/js/data/itemdata.js');
const { buildMobData } = await import('../../shared/js/data/mobdata.js');
const { PACKETS, unpack } = await import('../../shared/js/packets.js');
const { normalizeLines } = await import('../../shared/js/questlang.js');

const FILE = new URL('../../shared/test/rules.json', import.meta.url);
const GODOT_FIELDS = new URL('../../../godot-client/scripts/net/packet_fields.gd', import.meta.url);

// The same "random" numbers every time.
let seed = 1;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const int = (min, max) => min + Math.floor(random() * (max - min + 1));
const pick = (list) => list[int(0, list.length - 1)];
const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));

const ITEMS = [
    ...['sword', 'bow', 'hammer', 'axe', 'helm', 'chest', 'gloves', 'boots'].flatMap((type, t) =>
        [1, 3, 10, 10, 30].map((modifier, i) => ({ id: 100 + t * 10 + i, name: type + i, type, modifier, level: modifier + i }))
    ),
    { id: 90, name: 'practice sword', type: 'sword', modifier: 2, level: 0 }, // 0 is a level
    { id: 91, name: 'no level', type: 'sword', modifier: 4 },
    { id: 92, name: 'old sword', type: 'sword', modifier: 5, legacy: 1 },
    { id: 93, name: 'last sword', type: 'sword', modifier: 50, level: 50 },
    { id: 94, name: 'dream sword', type: 'sword', modifier: 51, level: 51 }, // nobody gets there
    { id: 20, name: 'potion', type: 'object', typemod: 'health', modifier: 50, buy: 5, buyCount: 10 },
    { id: 21, name: 'big potion', type: 'object', typemod: 'healthpercent', modifier: 20, buy: 40, cooldown: 25 },
    { id: 22, name: 'quick drink', type: 'object', typemod: 'other', modifier: 5, buy: 3, cooldown: 0 },
    { id: 30, name: 'wood', type: 'craft' },
    { id: 31, name: 'untyped' }
];
const CRAFTS = [{ o: 100, i: [[30, 2]] }, { o: 100, i: [[31, 1]] }, { o: 20, i: [[30, 1]] }];
const MOBS = {
    Rat: { kind: 1, spriteName: 'rat', hpMod: 0.5, attackRange: 1, isAggressive: 1, moveSpeedMod: 0.7, idleSpeedMod: 0.5, attackRateMod: 1.5 },
    deathKnight: { kind: 2, name: 'Death Knight', spriteName: 'dk', level: 40, attackRange: 3, moveSpeedMod: 2 },
    Plain: { kind: 3 }
};

// 40 x 30 tiles: scattered walls, a closed room no one can walk into, trees, doors,
// and camera areas that overlap.
function makeMap() {
    const width = 40, height = 30;
    const collision = times(width * height, () => (random() < 0.18 ? 1 : 0));
    for (let i = 0; i < 7; i++)
        for (const [x, y] of [[30 + i, 20], [30 + i, 26], [30, 20 + i], [36, 20 + i]]) collision[y * width + x] = 1;
    return {
        width, height, tilesize: 16, collision,
        data: collision.map((wall) => (wall ? pick([5, 678, [12, 295], [12, 13]]) : 12)),
        doors: [
            { x: 16, y: 16, width: 32, height: 16, tmap: 3, tx: 0, ty: 40, to: 1, tminLevel: 5 },
            { x: 80, y: 0, tmap: 0, tmaxLevel: 9, rel: 1 },
            { x: 0, y: 96, width: 16, height: 16, tminLevel: 2, tmaxLevel: 200 }
        ],
        camera: [
            { id: 1, x: 0, y: 0, w: 320, h: 480 },
            { id: 2, x: 288, y: 0, w: 320, h: 240 },
            { id: 3, x: 288, y: 208, w: 200, h: 200 }
        ],
        high: []
    };
}

function loadMap(data) {
    const map = Object.assign(Object.create(GameMap.prototype), { mapIndex: 7, gridReady: true, _prevCameraAreas: [] });
    data = structuredClone(data);
    map._initMap(data);
    map._generate();
    map.tileDataLoaded = true;
    map._initMapObjects(data);
    return map;
}

const player = (fields) => Object.assign(Object.create(Player.prototype), { isColliding: () => false, hasClearShot: () => true }, fields);

const slotKinds = (kinds) => times(5, (slot) => kinds.filter((k) => ItemTypes.getEquipmentSlot(k) === slot));
const itemRoom = (itemKind) => {
    const itemDurabilityMax = int(1, 18) * 50;
    return { itemKind, itemNumber: int(1, 32), itemDurability: int(0, itemDurabilityMax), itemDurabilityMax, itemExperience: int(0, 40000) };
};
const plainRoom = (r) => r && { kind: r.itemKind, number: r.itemNumber, dur: r.itemDurability, durMax: r.itemDurabilityMax, exp: r.itemExperience };
const orNone = (price) => (Number.isNaN(price) ? -1 : price);

// Each case is what goes in, then what must come out.
function buildRules() {
    seed = 1;
    const kinds = buildItemKinds(structuredClone(ITEMS), structuredClone(CRAFTS));
    const ids = Object.keys(kinds).map(Number).filter((k) => kinds[k]);
    const gear = ids.filter((k) => ItemTypes.isEquipment(k));
    const worn = slotKinds(gear.filter((k) => !kinds[k].legacy));
    const mapData = makeMap();
    const map = loadMap(mapData);
    const rules = { data: { items: ITEMS, crafts: CRAFTS, mobs: MOBS, map: mapData } };

    rules.constants = {
        G_TILESIZE: constants.G_TILESIZE,
        G_MOVE_DELAY: constants.G_MOVE_DELAY,
        ATTACK_INTERVAL: constants.ATTACK_INTERVAL,
        REVIVE_DELAY_MS: constants.REVIVE_DELAY_MS,
        CHEST_KIND: constants.CHEST_KIND,
        MOVE_FPS: transition.MOVE_FPS,
        MOVE_SPEED_SCALE: transition.MOVE_SPEED_SCALE,
        MAX_CATCHUP_MS: transition.MAX_CATCHUP_MS,
        DIALOGUE_DELAY_DEFAULT: Types.DIALOGUE_DELAY_DEFAULT
    };

    rules.items = [...ids, 1003].map((k) => [k, {
        level: kinds[k] ? kinds[k].level ?? 0 : null, cooldown: kinds[k]?.cooldown ?? null, crafts: kinds[k]?.craft.length ?? 0,
        slot: ItemTypes.getEquipmentSlot(k), buy: ItemTypes.getBuyPrice(k), craftPrice: ItemTypes.getCraftPrice(k),
        equipment: ItemTypes.isEquipment(k), weapon: ItemTypes.isWeapon(k), archer: ItemTypes.isArcherWeapon(k),
        harvest: ItemTypes.isHarvestWeapon(k), stacked: ItemTypes.isStackedItem(k), healing: ItemTypes.isHealingItem(k)
    }]);
    rules.prices = times(150, () => {
        const room = itemRoom(pick(gear));
        return [plainRoom(room), {
            enchant: orNone(ItemTypes.getEnchantPrice(room)),
            sell: ItemTypes.getEnchantSellPrice(room), auction: ItemTypes.getAuctionPrice(room), repair: ItemTypes.getRepairPrice(room), canRepair: ItemTypes.canRepair(room)
        }];
    });
    rules.lists = [1, 2, 3, 4].flatMap((type) => [[0, 100], [1, 9], [10, 30]].map(([min, max]) => [[type, min, max],
        ItemTypes.getItemListBy(type, min, max).map((i) => [Number(i.kind), i.buyPrice, i.craftPrice, i.buyCount])]));

    rules.mobs = Object.values(buildMobData(MOBS).Kinds).map((m) => [m.kind, {
        key: m.key, name: m.name, level: m.level, attackRange: m.attackRange, isAggressive: m.isAggressive,
        moveSpeed: m.moveSpeed, idleSpeed: m.idleSpeed, attackRate: m.attackRate, hp: m.hp, spriteName: m.spriteName ?? ''
    }]);

    rules.levels = times(150, (i) => (i < 5 ? i : Math.floor(random() ** 4 * 3e8))).map((xp) => [xp,
        [Types.getLevel(xp), Types.getAttackLevel(xp), Types.getDefenseLevel(xp), Types.getWeaponLevel(xp), Types.getSkillLevel(xp)]]);

    rules.skillProgress = [0, 1, 54, 215, 216, 5000, 1e9].map((xp) => [xp, Types.getSkillProgress(xp)]);

    rules.combat = times(100, () => {
        const rooms = worn.map((list) => (random() < 0.3 ? null : itemRoom(pick(list))));
        const exp = Object.fromEntries(['attack', 'defense', 'sword', 'bow', 'hammer', 'axe'].map((k) => [k, int(0, 1e7)]));
        const stats = { attack: int(0, 150), defense: int(0, 150), luck: int(0, 150), exp };
        const entity = { level: int(1, 50), stats };
        entity.items = new PlayerItems(entity);
        entity.items.equipment = Object.assign(Object.create(EquipmentHandler.prototype), { rooms, weaponSlot: 4 });
        const combat = new PlayerCombat(entity);
        return [{ level: entity.level, stats, equipment: rooms.map(plainRoom) },
            { crit: combat.baseCrit(), critDef: combat.baseCritDef(), damage: combat.baseDamage(), damageDef: combat.baseDamageDef() }];
    });

    rules.moveDelays = [0, 100, 350, 440, 500, 700].map((speed) => {
        const p = player({});
        p.setMoveRate(speed);
        return [speed, Math.round(p.moveDelay * 1e6)];
    });

    // Someone at `at`, facing `o`, and something at `to`.
    rules.reach = times(200, () => {
        const at = [int(200, 400), int(200, 400)], step = pick([1, 1, 8]);
        const to = [at[0] + int(-24, 24) * step, at[1] + (random() < 0.3 ? 0 : int(-24, 24) * step)];
        if (random() < 0.2) to[1] = at[1] + Math.abs(to[0] - at[0]); // a perfect diagonal
        const o = int(1, 4), range = pick([1, 1, 3, 10]);
        const e = player({ x: at[0], y: at[1], orientation: o, attackRange: range, currentAnimation: null });
        const other = { x: to[0], y: to[1] };
        const want = {
            distance: Utils.realDistance(at, to), direction: e.getOrientationTo(to), facing: e.isFacingEntity(other),
            canReach: e.canReach(other), nextTo: e.isNextTooEntity(other), adjacent: e.isAdjacentEntity(other), over: e.isOverPosition(...to),
            nextToTile: e.isNextTooTile(...to), inReach: e.isInReach(...to), nextTile: e.nextTile(), beside: e.getTilePositionNextTo(0, 2)
        };
        want.turnsTo = e.lookAt(...to);
        return [{ at, to, o, range }, want];
    });

    // Where to stand `range` tiles or less from `to`, with someone else around: standing still,
    // on a path, on a path to somewhere new, or on the keys.
    rules.spots = times(200, (i) => {
        const at = [int(0, 400), int(0, 400)], to = [int(6, 18) * 16 + 8, int(6, 18) * 16 + 8], range = pick([1, 1, 1, 2, 10]);
        const near = () => [to[0] + int(-1, 1) * 16, to[1] + int(-1, 1) * 16];
        const other = { doing: ['standing', 'path', 'redirected', 'keys'][i % 4], at: near(), o: int(1, 4), blocked: random() < 0.2 };
        if (i % 4 === 1 || i % 4 === 2) other.path = [other.at, near()];
        if (i % 4 === 2) other.redirect = near();
        const e = player({
            x: other.at[0], y: other.at[1], orientation: other.o, path: other.path ?? null,
            newDestination: other.redirect ? { x: other.redirect[0], y: other.redirect[1] } : null,
            movement: { inProgress: i % 4 !== 0 }, isColliding: () => other.blocked
        });
        const me = player({ x: at[0], y: at[1], getEntitiesAroundPos: () => [e] });
        const spot = me.getClosestSpot({ x: to[0], y: to[1] }, 1, range);
        return [{ at, to, range, other }, spot && [spot.x, spot.y]];
    });

    rules.doors = map.doors.map((d) => [d.id, {
        rect: [d.x, d.y, d.width, d.height], tmap: d.tmap, to: [d.tx, d.ty], orientation: d.orientation,
        minLevel: d.minLevel, maxLevel: d.maxLevel, hasMaxLevel: d.hasMaxLevel, rel: d.rel
    }]);
    rules.map = times(400, () => {
        const [x, y] = [int(-30, 670), int(-30, 510)];
        return [[x, y], { box: map.isColliding(x, y), point: map.isCollidingPoint(x, y), door: map.getDoor({ x, y })?.id ?? -1,
            harvest: map.getHarvestTileType({ gx: Math.floor(x / 16), gy: Math.floor(y / 16) }) ?? '' }];
    });
    // Across a few tiles, as with a bow.
    rules.shots = times(300, () => {
        const from = [int(0, 639), int(0, 479)];
        const to = [Utils.clamp(0, 639, from[0] + int(-10, 10) * 16), Utils.clamp(0, 479, from[1] + int(-10, 10) * 16)];
        return [[from, to], map.hasClearShot(...from, ...to)];
    });
    // Only whether there is a way: the Godot client finds its own, usually with fewer turns.
    const game = Object.assign(Object.create(Game.prototype), { currentMap: map, mapStatus: 2, pathfinder: new Pathfinder(map.width, map.height) });
    rules.paths = times(80, (i) => {
        const free = (inRoom) => {
            for (;;) {
                const [x, y] = inRoom ? [int(31, 35), int(21, 25)] : [int(1, 38), int(1, 28)];
                if (!map.isCollidingPoint(x * 16 + 8, y * 16 + 8)) return [x * 16 + 8, y * 16 + 8];
            }
        };
        const [from, to] = [free(false), free(i % 10 === 0)];
        return [[from, to], !!game.findPath({ id: 1, x: from[0], y: from[1] }, ...to)];
    });
    // A walk through the camera areas: the one shown after each step.
    const walk = [[100, 100], [290, 100], [300, 100], [330, 100], [310, 100], [280, 100], [300, 230], [300, 300], [330, 300], [330, 220], [330, 100], [600, 400], [300, 220]];
    rules.camera = walk.map(([x, y]) => {
        map.currentCameraArea = map.getCurrentCameraArea({ x, y }) || null;
        return [[x, y], map.currentCameraArea?.id ?? -1];
    });

    rules.lines = [null, 'a', [0, 'a'], [1, 'a'], ['a', 'b'], [[0, 'a'], [1, 'b']], [[1, 'a']], [[1], 'b', null], []].map((raw) => [raw, normalizeLines(raw)]);
    rules.shortNumbers = [[0, 2], [1000, 2], [1001, 0], [15300, 1], [1000000, 0], [2340000, 2], [1000000000, 0], [7200000000, 1], [3400000000000, 1]]
        .map(([value, fixed]) => [[value, fixed], String(Utils.getNumShortHand(value, fixed))]);
    rules.messages = [[null, Types.Messages]];
    // Every message of the list: whole, without what may be missing, and with nothing in it.
    rules.packets = Object.entries(PACKETS).flatMap(([name, list]) => {
        const [message, kind] = name.split(':');
        const fields = list.split(' ');
        const value = (field, i) => (field.endsWith('#') ? Number(kind ?? 99) : /\$\??$/.test(field) ? 'text ' + i : /\*\??$/.test(field) ? [i, 'any'] : i + 3);
        const whole = fields.flatMap((field, i) => (field.startsWith('...') ? [value(field, i), value(field, i + 1)] : [value(field, i)]));
        const least = fields.filter((field) => !/^\.\.\.|\?$/.test(field)).map(value);
        const empty = fields.filter((field) => !field.startsWith('...')).map((field, i) => (field.endsWith('#') ? value(field, i) : null));
        return [whole, least, empty, []].map((data) => [[message, data], unpack(Types.Messages[message], data)]);
    });
    rules.names = ['Bob', 'B ob<b>', 'Zo\u00eb_9', ''].map((name) => [name, Utils.stripNameChars(name)]);
    // The slot in the bag of the weapon a player of this level harvests with, or -1.
    rules.harvestWeapon = times(100, () => {
        const tools = gear.filter((k) => ['hammer', 'axe', 'sword'].includes(kinds[k].type));
        const bag = times(6, () => (random() < 0.2 ? null : itemRoom(pick(tools))));
        const [level, type] = [int(1, 40), pick(['hammer', 'axe'])];
        const found = Object.assign(Object.create(Game.prototype), {
            player: { level }, inventory: { maxNumber: bag.length, rooms: structuredClone(bag) }
        }).findHarvestWeapon(type);
        return [{ level, type, bag: bag.map(plainRoom) }, found ? found.slot : -1];
    });
    return JSON.parse(JSON.stringify(rules));
}

// Its own file, with nothing else in it: PACKETS as the Godot client has it.
function godotFields(old) {
    const licence = old.slice(0, old.search(/\r?\n\r?\n/)).replaceAll('\r', '');
    const lines = Object.entries(PACKETS).map(([name, list]) => `\t"${name}": "${list}",`);
    const text = `${licence}

class_name PacketFields
## What is in each message the game server sends: a copy of the list in
## shared/js/packets.js, which explains it. Don't change it here:
## client/test/app/sharedrules.test.js writes it. Packets reads messages with it.

const FIELDS := {
${lines.join('\n')}
}
`;
    return old.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text;
}

test('the Godot client has the same list of what is in each message', () => {
    const old = readFileSync(GODOT_FIELDS, 'utf8');
    if (process.env.UPDATE) writeFileSync(GODOT_FIELDS, godotFields(old));
    else assert.equal(old, godotFields(old), 'see the top of this file');
});

test('shared/test/rules.json has the answers of shared/js', () => {
    const rules = buildRules();
    if (process.env.UPDATE) {
        const lines = (value) => (Array.isArray(value) ? '[\n  ' + value.map((v) => JSON.stringify(v)).join(',\n  ') + '\n ]' : JSON.stringify(value));
        writeFileSync(FILE, '{\n' + Object.entries(rules).map(([name, value]) => ' ' + JSON.stringify(name) + ': ' + lines(value)).join(',\n') + '\n}\n');
        return;
    }
    const saved = JSON.parse(readFileSync(FILE, 'utf8'));
    assert.deepEqual(Object.keys(saved), Object.keys(rules));
    for (const name of Object.keys(rules))
        assert.deepEqual(saved[name], rules[name], name + ' differs: see the top of this file');
});

test('the cases cover both answers', () => {
    const rules = buildRules();
    for (const key of ['facing', 'canReach', 'nextTo', 'adjacent', 'nextToTile', 'inReach'])
        assert.equal(new Set(rules.reach.map(([, want]) => want[key])).size, 2, key);
    assert.equal(new Set(rules.shots.map(([, clear]) => clear)).size, 2, 'shots');
    assert.equal(new Set(rules.paths.map(([, found]) => found)).size, 2, 'paths');
    assert.equal(new Set(rules.camera.map(([, area]) => area)).size, 4, 'camera areas');
    assert.ok(rules.map.some(([, want]) => want.harvest) && rules.map.some(([, want]) => want.door >= 0), 'trees and doors');
});
