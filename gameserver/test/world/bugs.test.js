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

// Assorted gameserver bugs, each found in play or by reading the code.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from '../helpers/gameworld.js';
import { Types, ItemTypes } from '../../js/core/common.js';
import NpcData from '../../js/data/npcdata.js';
import SkillData from '../../js/data/skilldata.js';
import Scheduler from '../../js/core/scheduler.js';
import EntityArea from '../../js/area/entityarea.js';
import Player from '../../js/entity/player/player.js';
import EntityQuests from '../../js/quests/entityquests.js';
import QuestData from '../../js/data/questdata.js';
import Quest, { getQuestObject } from '../../js/quests/quest.js';
import BanManager from '../../js/world/banmanager.js';
import ItemRoom from '../../js/items/itemroom.js';
import ItemData from '../../js/data/itemdata.js';
import { runCommand } from '../../js/console/commands.js';

const M = Types.Messages;
const send = (p, ...message) => p.connection.receive(message);
// What is waiting to be sent to a player.
const queued = (p, type) =>
    p.map.entities.broadcaster.packets.get(p.id).filter((m) => m[0] === type);
const FLASK = 34, INGOT = 305, SWORD = 200;
const item = (slot, kind, count = 1, fields = {}) => ({
    slot, kind, count, durability: 900, durabilityMax: 900, experience: 0, ...fields
});
function addNpc(map, title) {
    const kind = Number(Object.keys(NpcData.Kinds).find((k) => {
        const npc = NpcData.Kinds[k];
        return npc && (npc.name || npc.uid) === title;
    }));
    map.entities.npcs.set(title, { id: 1, kind, x: 168, y: 168 });
}
function moveTo(p, map) {
    p.map.entities.removePlayer(p, false);
    p.setMap(map);
    map.entities.addPlayer(p);
    p.setPosition(168, 168);
}

test('whispers and party invites reach a player on another map, with a name', (t) => {
    const { world, join } = makeWorld(t, 2);
    const [a, b] = [join('Aa'), join('Bb')];
    a.chatCooldown = { tryUse: () => true };
    moveTo(b, world.maps[1]);
    send(a, M.CW_CHAT, '/w Bb hello');
    assert.deepEqual(queued(b, M.WC_CHAT), [[M.WC_CHAT, a.id, 'whisper', '(whisper) hello', 'Aa']]);
    send(a, M.CW_PARTY, 1, 'Bb', 0);
    assert.deepEqual(queued(b, M.WC_PARTY), [[M.WC_PARTY, 2, a.id, 'Aa']]);
    send(b, M.CW_PARTY, 1, 'Aa', 1);
    assert.deepEqual(a.party.players, ['Aa', 'Bb']);
});

test('everyone in a party gets its member list, and none once out of it', (t) => {
    const { join } = makeWorld(t);
    const [a, b, c] = [join('Aa'), join('Bb'), join('Cc')];
    for (const p of [b, c]) {
        a.packetHandler._lastInviteTime = 0;
        send(a, M.CW_PARTY, 1, p.name, 0);
        send(p, M.CW_PARTY, 1, 'Aa', 1);
    }
    const list = (p) => queued(p, M.WC_PARTY).filter((m) => m[1] === 1).at(-1).slice(2);
    for (const p of [a, b, c]) assert.deepEqual(list(p), ['Aa', 'Bb', 'Cc']);
    send(a, M.CW_PARTY, 2, 'Cc', null);
    assert.deepEqual([a, b, c].map(list), [['Aa', 'Bb'], ['Aa', 'Bb'], []]);
});

test('things the shop pays nothing for are kept, not sold', (t) => {
    const { map, join } = makeWorld(t);
    addNpc(map, 'Beginner shop');
    const p = join('Hero', { inventory: [item(0, INGOT, 50), item(1, SWORD)] });
    send(p, M.CW_STORESELL, 0, 0);
    assert.deepEqual([p.items.inventory.hasItemCount(INGOT), p.items.gold[0]], [50, 0]);
    send(p, M.CW_STORESELL, 0, 1);
    assert.deepEqual([p.items.inventory.hasItemCount(SWORD), p.items.gold[0]], [0, 125]);
});

test('only what buyers are shown can be auctioned', (t) => {
    const { world, map, join } = makeWorld(t);
    world.auction.load([]);
    addNpc(map, 'Auction');
    const p = join('Hero', { inventory: [item(0, INGOT, 5), item(1, SWORD)] });
    send(p, M.CW_AUCTIONSELL, 0, 10);
    assert.deepEqual([world.auction.auctions.length, p.items.inventory.hasItemCount(INGOT)], [0, 5]);
    send(p, M.CW_AUCTIONSELL, 1, 10);
    assert.equal(world.auction.auctions.length, 1);
});

test('enchanting keeps the experience an item has earned', (t) => {
    const { map, join } = makeWorld(t);
    addNpc(map, 'Enchant');
    const EXP = ItemTypes.itemExpForLevel;
    const p = join('Hero', { info: { gold: 9e8 }, inventory: [item(0, SWORD, 5, { experience: EXP[5] - 10 })] });
    send(p, M.CW_STORE_MODITEM, 1, 0, 0);
    const sword = p.items.inventory.rooms[0];
    assert.deepEqual([sword.itemNumber, sword.itemExperience], [6, EXP[5]]);
    assert.equal(ItemTypes.getItemLevel(sword.itemExperience + 1), 6);
});

test('moving part of a stack moves only that part', (t) => {
    const { map, join } = makeWorld(t);
    addNpc(map, 'Bank');
    const p = join('Hero', { inventory: [item(0, FLASK, 10), item(1, INGOT, 3), item(2, FLASK, 98)] });
    const { inventory, bank } = p.items;
    const counts = () => [inventory.hasItemCount(FLASK), bank.hasItemCount(FLASK)];
    send(p, M.CW_ITEMSLOT, 1, 0, 0, 4, 1, 0); // an empty slot
    assert.deepEqual(counts(), [104, 4]);
    send(p, M.CW_ITEMSLOT, 1, 0, 0, 3, 1, 0); // onto that stack
    assert.deepEqual(counts(), [101, 7]);
    send(p, M.CW_ITEMSLOT, 1, 1, 0, 2, 0, -1); // any slot
    assert.deepEqual(counts(), [103, 5]);
    send(p, M.CW_ITEMSLOT, 1, 0, 2, 50, 0, 1); // onto something else: nothing
    assert.equal(inventory.rooms[1].itemKind, INGOT);
    const [big, small] = [2, 0].map((i) => inventory.rooms[i].itemNumber);
    send(p, M.CW_ITEMSLOT, 1, 0, 0, 1, 0, 2); // no further than a full stack
    send(p, M.CW_ITEMSLOT, 1, 0, 0, 2, 0, 2);
    assert.equal(inventory.rooms[2].itemNumber, Math.min(100, big + Math.min(small, 3)));
    assert.deepEqual(counts(), [103, 5]);
    send(p, M.CW_ITEMSLOT, 1, 1, 0, 5, 0, -1); // all of it
    assert.deepEqual(counts(), [108, 0]);
});

test('health comes back some time after a player hit, not while a monster attacks', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1760000000000 });
    const { world, map, join } = makeWorld(t);
    const [a, b] = [join('Aa'), join('Bb')];
    const regained = () => {
        const { hp } = b.stats;
        world.regenTick();
        return b.stats.hp > hp;
    };
    a.engage(b);
    b.onDamage(a, b.stats.hpMax - 10, 0, 0, true);
    assert.equal(regained(), false);
    t.mock.timers.tick(10001);
    assert.equal(regained(), true);
    const mob = map.entities.addMob(1, 200, 168, null);
    mob.createAttackLink(b);
    assert.equal(regained(), false);
});

test('a player sees the damage of an attacker who has gone elsewhere', (t) => {
    const { world, join } = makeWorld(t, 2);
    const [a, b] = [join('Aa'), join('Bb')];
    moveTo(a, world.maps[1]);
    a.x = a.y = 50000;
    const near = join('Cc');
    b.onDamage(a, 5, 0, 0, false);
    assert.deepEqual([b, near].map((p) => queued(p, M.WC_DAMAGE).length), [1, 1]);
});

test('a kill that drops a quest item gives gold as well', (t) => {
    const { world, map, join } = makeWorld(t);
    const p = join('Hero');
    const mob = map.entities.addMob(1, 200, 168, null);
    mob.questDrops = { 1001: 1000 };
    world.loot.handleDropItem(mob, p);
    assert.deepEqual([...map.entities.items.values()].map((i) => i.room.itemKind), [1001]);
    assert.ok(p.items.gold[0] > 0);
});

test('a node that has respawned still belongs to its area', (t) => {
    const { map } = makeWorld(t);
    const area = new EntityArea(map, 1, 160, 160, 64, 64);
    const [node, removed] = [168, 200].map((x) => {
        const n = map.entities.addNode(1, x, 168);
        area.addToArea(n);
        return n;
    });
    node.die();
    removed.die();
    map.entities.removeEntity(removed, false);
    assert.equal(area.entities.length, 0);
    Scheduler.tick(Date.now() + 10 * 60 * 1000);
    assert.deepEqual(area.entities, [node]);
});

test('a player who leaves while walking is gone from the map', (t) => {
    const { map, join } = makeWorld(t);
    const p = join('Hero');
    send(p, M.CW_MOVEPATH, Date.now() - 200, p.id, 4, 0, [[168, 168], [264, 168]]);
    assert.ok(p.isMovingPath());
    p.x += 5;
    p.packetHandler.leave();
    p.connection.lose();
    assert.equal(map.entities.spatialIndex.spatial.flat(2).length, 0);
});

test('the rising chance of a quest item is each player\'s own', (t) => {
    const { map, join } = makeWorld(t);
    const id = Object.keys(QuestData.Data).find((k) => QuestData.Data[k].object2 && !QuestData.Data[k].level);
    const defined = QuestData.Data[id];
    const chance = defined.object2.chance;
    const [a, b] = [join('Aa'), join('Bb')];
    const npc = Object.assign(Object.create(null), { id: 1, npcQuestId: defined.npcQuestId, map });
    const quests = new EntityQuests(npc);
    quests.quests[id] = defined;
    const mob = { kind: defined.object.kind, questDrops: {} };
    quests.acceptQuest(a, id);
    for (let i = 0; i < 5; i++) a.quests.questAboutItemCheck(mob, a.quests.quests[0]);
    assert.equal(a.quests.quests[0].object2.chance, chance + 5);
    quests.acceptQuest(b, id);
    assert.deepEqual([defined.object2.chance, b.quests.quests[0].object2.chance], [chance, chance]);
    assert.deepEqual(b.quests.quests[0].toArray(), defined.toArray());
});

test('a quest item cannot be worn, and trying is no error', (t) => {
    const LOOT = 1001;
    const { join } = makeWorld(t);
    const p = join('Hero', { inventory: [item(0, LOOT, 3)] });
    console.error.mock.resetCalls();
    send(p, M.CW_ITEMSLOT, 1, 0, 0, 1, 2, -1);
    assert.equal(console.error.mock.callCount(), 0);
    assert.equal(p.items.inventory.rooms[0].itemNumber, 3);
    assert.deepEqual(p.items.equipment.rooms.filter(Boolean), []);
});

test('console bans find the account whatever the case it is typed in', (t) => {
    const { world, join } = makeWorld(t);
    world.ban = new BanManager(world);
    const p = join('Hero');
    runCommand('banuser Hero 2', { world });
    assert.equal(p.connection.gone, true);
    assert.equal(world.ban.isUserBanned('hero'), true);
    runCommand('unbanuser HERO', { world });
    assert.equal(world.ban.isUserBanned('hero'), false);
});

// A placed mob first gets a random level: its gear was that level's.
test('a placed mob drops the gear of the level it was given', (t) => {
    const { map } = makeWorld(t);
    const gearOf = (mob) => Object.keys(mob.drops).filter((k) => ItemTypes.isEquipment(k));
    const levels = (mob) => gearOf(mob).map((k) => ItemData.Kinds[k].level);
    for (let i = 0; i < 20; i++) {
        const mob = map.entities.addMob(4, 168, 168, null);
        mob.setLevel(20);
        assert.ok(gearOf(mob).length > 0);
        assert.ok(levels(mob).every((level) => level >= 10 && level < 25));
        const before = { ...mob.drops };
        mob.respawner.createBoss(10);
        assert.ok(gearOf(mob).every((k) => mob.drops[k] === before[k] * 10));
    }
    const { EntityTypes } = Types;
    const mob = map.entities.createEntity({ type: EntityTypes.MOB, kind: 4, x: 168, y: 168, level: 20 });
    assert.deepEqual([mob.level, mob.stats.hp, mob.stats.attack], [20, mob.getHpMax(), mob.data.attack * 20]);
});

test('others see a weapon that breaks go', (t) => {
    const { join } = makeWorld(t);
    const [a, b] = [join('Aa'), join('Bb')];
    // killing with a sword that is used up, and can or can't be repaired
    const kill = (max) => {
        a.items.equipment.rooms[4] = max === null ? null : new ItemRoom([SWORD, 1, 1, max, 0]);
        b.map.entities.broadcaster.packets.get(b.id).length = 0;
        a.onKillEntity({ stats: { hpMax: 5000 }, level: 1, getXP: () => 0 }, 5000, 0);
        return [!!a.items.getWeapon(), queued(b, M.WC_SET_SPRITE).length];
    };
    assert.deepEqual(kill(100), [true, 0]);
    assert.deepEqual(kill(50), [false, 1]);
    assert.equal(a.sprites[1], 0);
    assert.deepEqual(kill(null), [false, 0]); // bare hands
});

test('an old auction list never leads to a listing that came later', (t) => {
    const { world, map, join } = makeWorld(t);
    const { auction } = world;
    addNpc(map, 'Auction');
    auction.load([]);
    const swords = [0, 1, 2, 3].map((slot) => item(slot, SWORD));
    const seller = join('Hero', { inventory: swords });
    const buyer = join('Buyer', { info: { gold: 5000 } });
    const add = (slot, price) => auction.add(seller, seller.items.inventory.rooms[slot], price, slot);
    const notices = () => queued(buyer, M.WC_NOTIFY).filter((m) => m[1] === 'SHOP').map((m) => m[2]);
    add(0, 100);
    send(buyer, M.CW_AUCTIONOPEN, 2);
    auction.remove(0); // sold to someone else
    add(1, 4000);
    // Two clicks on the listing they still see; the first gets them a new list.
    send(buyer, M.CW_AUCTIONBUY, 0, 2);
    assert.deepEqual(notices(), ['SHOP_MISMATCH']);
    send(buyer, M.CW_AUCTIONBUY, 0, 2);
    assert.deepEqual([notices().length, buyer.items.gold[0]], [1, 5000]);
    send(buyer, M.CW_AUCTIONBUY, 1, 2);
    assert.equal(buyer.items.gold[0], 1000);

    // At the last index a client can name, it starts again, past those in use.
    add(2, 100);
    auction.nextIndex = 9999;
    auction.auctions = [auction.auctions[2], ...new Array(9999).fill(null)];
    add(3, 100);
    assert.deepEqual([!!auction.auctions[9999], auction.nextIndex], [true, 0]);
    seller.items.inventory.rooms[0] = new ItemRoom([SWORD, 1, 900, 900, 0]);
    add(0, 100);
    assert.deepEqual([!!auction.auctions[1], auction.auctions.length], [true, 10000]);
});

test('everyone left in a party hears who has gone', (t) => {
    const { join } = makeWorld(t);
    const [a, b, c] = [join('Aa'), join('Bb'), join('Cc')];
    for (const p of [b, c]) {
        a.packetHandler._lastInviteTime = 0;
        send(a, M.CW_PARTY, 1, p.name, 0);
        send(p, M.CW_PARTY, 1, 'Aa', 1);
    }
    const leave = (p) => {
        for (const o of [a, b, c]) o.map.entities.broadcaster.packets.get(o.id).length = 0;
        send(p, M.CW_PARTY, 4, null, 0);
        return [a, b, c].map((o) => queued(o, M.WC_NOTIFY).map((m) => m.slice(2).join(' ')));
    };
    assert.deepEqual(leave(a), [['PARTY_YOU_LEFT Aa'], ['PARTY_PLAYER_LEFT Aa'], ['PARTY_PLAYER_LEFT Aa']]);
    assert.deepEqual(leave(c), [[], ['PARTY_PLAYER_LEFT Cc', 'PARTY_ALL_LEFT'], ['PARTY_ALL_LEFT', 'PARTY_YOU_LEFT Bb']]);
});

test('modgold and modgems say what they did', (t) => {
    const { world, join } = makeWorld(t);
    const p = join('Hero');
    const says = (cmd) => {
        console.info.mock.resetCalls();
        runCommand(cmd, { world });
        return console.info.mock.calls.at(-1).arguments[0];
    };
    assert.match(says('modgold hero 50'), /Hero has 50 gold/);
    assert.match(says('modgold hero -60'), /not changed.*50 gold/);
    assert.match(says('modgems Hero 5'), /Hero has 5 gems/);
    assert.match(says('modgems Hera 5'), /Hera is not online/);
    assert.match(says('modgold hero'), /how much gold/);
    assert.deepEqual([p.items.gold[0], p.user.gems], [50, 5]);
});

test('a potion can be used right away and again after its cooldown; a refused one is put back', (t) => {
    const { join } = makeWorld(t);
    const p = join('Hero', { inventory: [item(0, FLASK, 10)] });
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    // What drinking one tells the player: the slot's count, as they see it.
    const drink = () => {
        p.stats.hp = 10;
        p.map.entities.broadcaster.packets.get(p.id).length = 0;
        send(p, M.CW_ITEMSLOT, 0, 0, 0, 1);
        const slots = queued(p, M.WC_ITEMSLOT);
        assert.equal(slots.length, 1);
        assert.deepEqual(slots[0].slice(1, 5), [0, 1, 0, FLASK]);
        return [p.stats.hp > 10, slots[0][5]];
    };
    assert.deepEqual(drink(), [true, 9], 'just logged in');
    now += 5000;
    assert.deepEqual(drink(), [false, 9], 'too soon');
    now += 4900;
    assert.deepEqual(drink(), [true, 8], 'as the client\'s cooldown ends, a little early here');
    now += 9500;
    assert.deepEqual(drink(), [false, 8], 'coming early does not shorten the next cooldown');
    now += 100;
    assert.deepEqual(drink(), [true, 7]);
    now += 20000;
    p.isDead = true;
    assert.deepEqual(drink(), [false, 7], 'dead');
    p.isDead = false;
    p.map.entities.broadcaster.packets.get(p.id).length = 0;
    p.stats.hp = p.stats.hpMax;
    send(p, M.CW_ITEMSLOT, 0, 0, 0, 1);
    assert.equal(queued(p, M.WC_ITEMSLOT)[0][5], 7, 'not hurt');
});

test('the number healed is what was really gained', (t) => {
    const { join } = makeWorld(t);
    const p = join('Hero');
    const packets = p.map.entities.broadcaster.packets.get(p.id);
    p.stats.hp = p.stats.hpMax - 5;
    packets.length = 0;
    p.modHp(500);
    // [type, id, hp, hpMax, hpMod]
    assert.deepEqual(queued(p, M.WC_CHANGEPOINTS).map((m) => m[4]), [5]);
});

test('another bar can be added: it is filled, changed and sent like the health', (t) => {
    Types.Bars.push('ep');
    const { getBarMax } = Player.prototype;
    Player.prototype.getBarMax = function (bar) {
        return bar === 'ep' ? 50 + this.level * 10 : getBarMax.call(this, bar);
    };
    t.after(() => {
        Types.Bars.pop();
        Player.prototype.getBarMax = getBarMax;
    });
    const { join } = makeWorld(t);
    const p = join('Hero');
    const { hp, hpMax } = p.stats;
    assert.deepEqual([p.stats.ep, p.stats.epMax], [60, 60]);
    const packets = p.map.entities.broadcaster.packets.get(p.id);
    packets.length = 0;
    p.modBar('ep', -25);
    p.modBar('ep', -100);
    assert.equal(p.hasFullBar('ep'), false);
    // [type, id, then each bar's amount, maximum and change]
    assert.deepEqual(queued(p, M.WC_CHANGEPOINTS).map((m) => m.slice(2)), [
        [hp, hpMax, 0, 35, 60, -25],
        [hp, hpMax, 0, 0, 60, -35]
    ]);
    p.progression.incExp(Types.expForLevel[1] + 1);
    assert.deepEqual([p.level, p.stats.ep, p.stats.epMax], [2, 70, 70]);
    assert.deepEqual(queued(p, M.WC_STATINFO).at(-1).slice(-2), [70, 70]);
    assert.deepEqual(queued(p, M.WC_CHANGEPOINTS).at(-1).slice(-3), [70, 70, 0]);
});

test('a quest is found by its id as a number or as text, just accepted or loaded', (t) => {
    const { join } = makeWorld(t);
    const p = join('Hero');
    const id = Object.keys(QuestData.Data)[0];
    const def = QuestData.Data[id];
    assert.equal(def.id, Number(id));
    for (const quest of [Object.assign(new Quest(), def), new Quest([id, 1, 1])]) {
        p.quests.quests = [quest];
        assert.equal(p.quests.getQuestById(id), quest);
        assert.equal(p.quests.getQuestById(Number(id)), quest);
        assert.equal(p.quests.hasQuest(Number(id) + 1), false);
    }
});

test('a node taken off the map while it waits to respawn does not come back', (t) => {
    const { map } = makeWorld(t);
    const area = new EntityArea(map, 1, 160, 160, 64, 64);
    const node = (id) => {
        const e = {
            id, kind: 1, area, x: 168, y: 168, spawnDelay: 1000, respawned: 0, moved: 0,
            respawn() { this.respawned++; },
            setPosition() { this.moved++; }
        };
        map.entities.entities.set(id, e);
        return e;
    };
    const [stays, goes] = [node(9001), node(9002)];
    for (const e of [stays, goes]) area.respawn(e, 1000);
    map.entities.entities.delete(goes.id);
    Scheduler.tick(Date.now() + 5000);
    assert.deepEqual([stays.respawned, goes.respawned], [1, 0]);
    assert.equal(goes.moved, 0, 'which would put it back on the map');
    assert.deepEqual(area.entities, [stays]);
    map.entities.entities.delete(stays.id);
});

test('items moved between slots: part of a stack, onto a stack, swapped, equipped', (t) => {
    const { join } = makeWorld(t);
    const p = join('Hero', { inventory: [item(0, FLASK, 10), item(1, FLASK, 95), item(2, SWORD)] });
    p.level = 50;
    let shown = 0;
    p.broadcastSprites = () => shown++;
    const { inventory, equipment } = p.items;
    const bag = (...slots) => slots.map((i) => inventory.rooms[i] && [inventory.rooms[i].itemKind, inventory.rooms[i].itemNumber]);
    p.items.swapItem([0, 0, 4], [0, 5]);
    assert.deepEqual(bag(0, 5), [[FLASK, 6], [FLASK, 4]], 'part, to an empty slot');
    p.items.swapItem([0, 0, 5], [0, 5]);
    assert.deepEqual(bag(0, 5), [[FLASK, 1], [FLASK, 9]], 'part, onto the same');
    p.items.swapItem([0, 5, 8], [0, 1]);
    assert.deepEqual(bag(1, 5), [[FLASK, 100], [FLASK, 4]], 'no more than fit on a stack');
    p.items.swapItem([0, 5, 2], [0, 2]);
    assert.deepEqual(bag(5, 2), [[FLASK, 4], [SWORD, 1]], 'not part onto something else');
    p.items.swapItem([0, 5, 4], [0, 2]);
    assert.deepEqual(bag(5, 2), [[SWORD, 1], [FLASK, 4]], 'all of it changes places');
    assert.equal(shown, 0);
    p.items.swapItem([0, 5, 1], [2, 0]); // whichever slot was asked for
    assert.deepEqual([bag(5), equipment.getWeapon().itemKind, shown], [[null], SWORD, 1]);
    p.items.swapItem([0, 2, 4], [2, 4]);
    assert.deepEqual([bag(2), equipment.getWeapon().itemKind], [[[FLASK, 4]], SWORD], 'a potion is not equipment');
});

test('gear breaks when it is used up and can not be repaired again', (t) => {
    const { join } = makeWorld(t);
    const p = join('Hero');
    const gear = p.items.equipment;
    // Wears a sword with `left` of `max` durability by 1.
    const wear = (left, max) => {
        gear.rooms[4] = new ItemRoom([SWORD, 1, left, max, 0]);
        p.map.entities.broadcaster.packets.get(p.id).length = 0;
        const kept = gear.degradeItem(4, 1);
        const told = queued(p, M.WC_NOTIFY).map((m) => m.slice(2));
        return [kept, !!p.items.getWeapon(), told];
    };
    const kept = [true, true, []];
    const broken = [false, false, [['ITEM_BROKE', ItemTypes.getName(SWORD)]]];
    // It can be repaired: it stays, with nothing left.
    for (const max of [51, 100, 900]) {
        assert.deepEqual(wear(1, max), kept);
        assert.equal(gear.degradeItem(4, 100), true);
        assert.equal(gear.rooms[4].itemDurability, 0);
    }
    // It can't: it stays until nothing is left.
    for (const max of [1, 30, 50]) {
        if (max > 1) assert.deepEqual(wear(2, max), kept);
        assert.deepEqual(wear(1, max), broken);
        assert.deepEqual(wear(0, max), broken);
    }
    assert.deepEqual(wear(0, 0), broken);
});

test('dying wears gear, and breaks only what can not be repaired', (t) => {
    const { join } = makeWorld(t);
    const [a, b] = [join('Aa'), join('Bb')];
    a.items.equipment.rooms[4] = new ItemRoom([SWORD, 1, 50, 50, 0]);
    a.items.equipment.rooms[1] = new ItemRoom([124, 1, 50, 100, 0]);
    b.map.entities.broadcaster.packets.get(b.id).length = 0;
    a.isDead = true;
    a.respawn();
    assert.equal(a.items.getWeapon(), null);
    assert.equal(a.items.equipment.rooms[1].itemDurability, 0);
    assert.equal(queued(b, M.WC_SET_SPRITE).length, 1);
});

test('talking to something that is not an NPC does nothing', (t) => {
    const { map, join } = makeWorld(t);
    const [p, other] = [join('Hero'), join('Other')];
    const errors = [];
    t.mock.method(console, 'error', (e) => errors.push(e));
    const thing = map.entities.createItem(new ItemRoom([34, 1, 0, 0]), 168, 168);
    for (const it of [thing, other]) send(p, M.CW_TALKTONPC, Types.EntityTypes.NPCSTATIC, it.id);
    assert.deepEqual(errors, []);
});

test('gear that is legacy now still counts in a fight', (t) => {
    const { join } = makeWorld(t);
    const p = join('Hero');
    p.items.equipment.rooms[4] = new ItemRoom([SWORD, 1, 900, 900, 0]);
    p.items.equipment.rooms[1] = new ItemRoom([124, 1, 900, 900, 0]);
    t.mock.method(Math, 'random', () => 0.5);
    const values = () => ['baseDamage', 'baseDamageDef', 'baseCrit', 'baseCritDef'].map((f) => p.combat[f](null));
    const before = values();
    const kinds = [SWORD, 124].map((k) => ItemTypes.KindData[k]);
    t.after(() => kinds.forEach((k) => (k.legacy = 0)));
    for (const k of kinds) k.legacy = 1;
    assert.deepEqual(values(), before);
});

test('an area attack hits the monsters around once, not with every hit after it', (t) => {
    const { map, join } = makeWorld(t);
    const p = join('Bob');
    const [target, near] = [184, 200].map((x) => map.entities.addMob(1, x, 168, null));
    const hits = [];
    for (const mob of [target, near]) mob.onDamage = () => hits.push(mob === target ? 'target' : 'near');
    const EXPLOSIVE = SkillData.Skills.findIndex((s) => s.skillType === 'attack' && s.targetType === 'enemy_aoe');
    const attack = (skill) => {
        p.attackedTime = { tryUse: () => true };
        p.packetHandler.combatHandler.handleHitEntity(p, [0, target.id, 4, skill]);
        return hits.splice(0).sort();
    };
    assert.deepEqual(attack(-1), ['target']);
    assert.deepEqual(attack(EXPLOSIVE), ['near', 'target']);
    assert.deepEqual(attack(-1), ['target']);
    assert.deepEqual(attack(EXPLOSIVE), ['target'], 'nor again before it has recharged');
    assert.deepEqual(p.activeEffects, []);
});

test('a quest item always has a chance to drop, whatever the player\'s level', (t) => {
    const { map, join } = makeWorld(t);
    const p = join('Hero');
    const npc = Object.assign(Object.create(null), { id: 1, npcQuestId: 1, map });
    const quests = new EntityQuests(npc);
    quests.getMobObject = () => getQuestObject([Types.EntityTypes.MOB, 1, 5, 0, 1, 100]);
    const chances = (level) => {
        p.level = level;
        const seen = new Map();
        for (let i = 0; i < 200; i++) {
            p.quests.quests.length = 0;
            assert.ok(quests.createQuestItemKind(p, 0));
            const { count, chance } = p.quests.quests[0].object2;
            seen.set(count, chance);
        }
        return [1, 2, 3, 4, 5].map((count) => seen.get(count));
    };
    assert.deepEqual(chances(1), [10, 20, 30, 40, 50]);
    assert.deepEqual(chances(50), [1, 1, 2, 2, 3]);
});

test('a mob wanders off no more often with many players around', (t) => {
    const { map, join } = makeWorld(t);
    const mob = map.entities.addMob(1, 184, 168, null);
    let asked = 0;
    mob.aiHandler.canRoam = () => void asked++;
    const roam = (players) => {
        asked = 0;
        for (let i = 0; i < 2000; i++) map.entities.mobAI.Roaming(players);
        return asked;
    };
    const players = ['Aa', 'Bb', 'Cc', 'Dd', 'Ee', 'Ff', 'Gg', 'Hh'].map((name) => join(name));
    const [alone, crowd] = [roam(players.slice(0, 1)), roam(players)];
    assert.ok(alone > 50 && crowd < alone * 2, alone + ' and ' + crowd);
    assert.equal(roam([]), 0);
});
