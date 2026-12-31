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
// A character's data from the userserver, into the game and back out in a save
// (entity/player/playerpersistence.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import { Types } from '../../js/core/common.js';
import protocol from '../../js/net/protocol.js';

const UM = Types.UserMessages;
const LEVEL_12 = Types.expForLevel[11] + 1;
const EXPS = ['base', 'attack', 'defense', 'move', 'sword', 'bow', 'hammer', 'axe', 'logging', 'mining'];
const stats = (level) => {
    const s = Types.defaultStatsForLevel(level);
    return Object.fromEntries(['attack', 'defense', 'health', 'luck', 'free'].map((k, i) => [k, s[i]]));
};
const item = (slot, kind, count, durability, durabilityMax, experience) =>
    ({ slot, kind, count, durability, durabilityMax, experience });

// The last save sent for a player.
const saved = (sent, name) =>
    sent.filter((m) => m[0] === UM.WU_SAVE_PLAYER_DATA && m[1] === name).at(-1);

test('everything loaded is in the save', (t) => {
    const { world, sent, join } = makeWorld(t);
    const quest = {
        id: 900001, type: 1, npcQuestId: 5, count: 3, status: 1, data1: 7, data2: 8,
        object: { type: 1, kind: 2, count: 10, chance: 0, minLevel: 1, maxLevel: 5 }
    };
    const info = {
        exps: Object.fromEntries(EXPS.map((n, i) => [n, n === 'base' ? LEVEL_12 : 100 + i])),
        stats: stats(12), gold: 1234, bankGold: 5678, skills: [5, 6, 7],
        pStats: { pvpKills: 3, pvpDeaths: 4 },
        sprites: { armor: 80, weapon: 1, archerArmor: 152, archerWeapon: 51 },
        colors: [3, 4], shortcuts: { 0: [0, 1, 34], 3: [3, 2, 1] },
        completeQuests: { 12: { npcid: 1 }, junk: { npcid: 2 } }
    };
    const load = world.userServer.handleLoadPlayerData;
    world.userServer.handleLoadPlayerData = function (msg) {
        const data = msg[1];
        data[2] = [quest, null, 'junk'];
        data[3] = [{ index: 1, total: 9, xpPaid: 2 }, { index: 9999, total: 1 }];
        data[5] = [item(95, 34, 40, 0, 0, 0)];
        data[6] = [item(4, 201, 2, 800, 850, 60)];
        return load.call(this, msg);
    };
    const inventory = [item(2, 34, 7, 0, 0, 0), item(29, 201, 1, 900, 900, 0)];
    const p = join('Hero', { gems: 55, info, inventory });
    p.save(true);

    const message = saved(sent, 'Hero');
    assert.equal(protocol.check(message).reason, '');
    assert.equal(message[3], 1);
    const [user, player, quests, achievements, inv, bank, equipment] = message[2];
    assert.deepEqual([user[0], user[1], user[2], user[4]], ['hero', null, 55, 5678]);
    assert.equal(player.name, 'Hero');
    assert.deepEqual(player.map, { mapIndex: 0, x: 168, y: 168, orientation: 2 });
    for (const k of ['exps', 'stats', 'gold', 'pStats', 'sprites', 'colors', 'shortcuts'])
        assert.deepEqual(player[k], info[k], k);
    assert.deepEqual(player.skills.slice(0, 4), [5, 6, 7, 0]);
    assert.deepEqual(player.completeQuests, { 12: { npcid: 1 } });
    assert.deepEqual(quests, [quest]);
    assert.deepEqual(achievements[1], { index: 1, total: 9, xpPaid: 2 });
    assert.deepEqual(achievements[0], { index: 0, total: 0, xpPaid: 0 });
    assert.deepEqual(inv, inventory);
    assert.deepEqual(bank, [item(95, 34, 40, 0, 0, 0)]);
    assert.deepEqual(equipment, [item(4, 201, 2, 800, 850, 60)]);

    p.save();
    assert.equal(saved(sent, 'Hero')[3], 0);
});

test('a record from before some fields existed is filled in', (t) => {
    const { join } = makeWorld(t);
    const p = join('Hero', {
        gems: null,
        info: {
            exps: { base: 0, attack: 1, defense: 2, move: 3 },
            sprites: { armor: 77, weapon: 0 },
            skills: [44], colors: undefined, shortcuts: undefined, completeQuests: undefined, pStats: undefined
        }
    });
    assert.deepEqual(EXPS.map((n) => p.stats.exp[n]), [0, 1, 2, 3, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(p.sprites, [77, 0, 151, 50]);
    assert.ok(p.skills.length > 1 && p.skills.every((s) => Number(s.skillXP) === 0));
    assert.deepEqual([p.colors, p.shortcuts, p.quests.completeQuests, p.user.gems], [[], {}, {}, 0]);
});

test('stats that do not fit the level are reset, and the player is told', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { map, join } = makeWorld(t);
    const p = join('Hero', { info: { stats: { attack: 50, defense: 2, health: 2, luck: 2, free: 0 } } });
    const s = Types.defaultStatsForLevel(1);
    assert.deepEqual([p.stats.attack, p.stats.defense, p.stats.health, p.stats.luck, p.stats.free], s);
    assert.equal(p.stats.hp, p.stats.hpMax);
    t.mock.timers.tick(3000);
    const queue = map.entities.broadcaster.packets.get(p.id);
    assert.ok(queue.some((m) => m.includes('STATS_RESET')));
});

test('points spent stay where they are, at any level', (t) => {
    const { sent, join } = makeWorld(t);
    // What the levels gave: 2 of each a level up to level 4, then 5 free ones.
    for (const level of [1, 2, 4, 5, 12, 50]) {
        const auto = 2 * Math.min(level, 4);
        const free = 5 * Math.max(level - 4, 0);
        const spent = { attack: auto + free, defense: auto, health: auto, luck: auto, free: 0 };
        const exps = { ...Object.fromEntries(EXPS.map((n) => [n, 0])), base: Types.expForLevel[level - 1] };
        const name = 'Hero' + String.fromCharCode(64 + level);
        const p = join(name, { info: { exps, stats: spent } });
        assert.equal(p.level, level);
        p.save(true);
        assert.deepEqual(saved(sent, name)[2][1].stats, spent);
    }
});

test('stats saved under the old level rules are reset', (t) => {
    const { join } = makeWorld(t);
    // Level 12: 2 of each for 9 levels, then 5 free ones.
    const exps = { ...Object.fromEntries(EXPS.map((n) => [n, 0])), base: LEVEL_12 };
    const p = join('Hero', { info: { exps, stats: { attack: 18, defense: 18, health: 18, luck: 18, free: 15 } } });
    assert.deepEqual([p.stats.attack, p.stats.free], [8, 40]);
});

test('a save that fails for one player is logged and leaves the next ones alone', (t) => {
    const { world, sent, join } = makeWorld(t);
    const [a, b] = [join('Aa'), join('Bb')];
    const items = a.items.itemStore[1];
    a.items.itemStore[1] = null;
    assert.doesNotThrow(() => world.savePlayers(true));
    assert.equal(saved(sent, 'Aa'), undefined);
    assert.ok(saved(sent, 'Bb'));
    a.items.itemStore[1] = items;
    a.save(true);
    assert.ok(saved(sent, 'Aa'));
    assert.ok(b);
});

test('nothing is kept of a character sent without a usable key', (t) => {
    const { world, sent } = makeWorld(t);
    world.userServer.handleLoadPlayerData(['Hero', [['hero', 'short', 0, '', 0], {}, [], [], [], [], []]]);
    assert.ok(!sent.some((m) => m[0] === UM.WU_PLAYER_LOADED));
});

test('the monster levels of a saved quest are the ones it has now', (t) => {
    const { world, join } = makeWorld(t);
    const id = 1030000004301; // had [43, 45], where there are none
    const load = world.userServer.handleLoadPlayerData;
    world.userServer.handleLoadPlayerData = function (msg) {
        msg[1][2] = [{
            id, type: 1, npcQuestId: 5, count: 3, status: 1, data1: 0, data2: 0,
            object: { type: 2, kind: 4, count: 10, chance: 0, minLevel: 43, maxLevel: 45 }
        }];
        return load.call(this, msg);
    };
    const [quest] = join('Hero').quests.quests;
    assert.deepEqual([quest.id, quest.count, quest.object.level], [id, 3, [0, 99]]);
});
