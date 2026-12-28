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

// A character's data, both ways: the userserver's record into a Player
// (createPlayer), and a Player into the record that is saved (playerSaveData).
// Every saved field is read and written here, side by side, so that one added
// to the save is not forgotten in the load.
//
// The record, as plain JSON with named fields (the userserver's
// database/redis/storageformat.js describes each; the shared protocol,
// shared/server/protocol/worlduser.js, checks it):
//   [userInfo, info, quests, achievements, inventory, bank, equipment]
// Loading fills in what records from before a field existed don't have.

import { fromSavedPosition, toSavedPosition } from '../../map/mapgroup.js';
import Utils from '../../../shared/server/serverutils.js';
import { Types } from '../../core/common.js';
import AppearanceData from '../../data/appearancedata.js';
import QuestData from '../../data/questdata.js';
import SkillData from '../../data/skilldata.js';
import Quest, { getQuestObject } from '../../quests/quest.js';
import ItemRoom from '../../items/itemroom.js';
import Inventory from '../../items/inventory.js';
import Bank from '../../items/bank.js';
import Equipment from '../../items/equipment.js';
import {
    getInitAchievements,
    getSavedAchievement
} from '../../world/taskhandler.js';
import { toAchievementTotal } from '../../../shared/js/achievementtotals.js';
import Player from './player.js';

const STAT_FIELDS = ['attack', 'defense', 'health', 'energy', 'luck', 'free'];
const EXP_FIELDS = ['base', 'attack', 'defense', 'move', 'sword', 'bow', 'hammer', 'axe', 'logging', 'mining'];
// player.sprites, by position.
const SPRITE_FIELDS = ['armor', 'weapon', 'archerArmor', 'archerWeapon'];
const DEFAULT_SPRITES = { archerArmor: 151, archerWeapon: 50 };
const QUEST_FIELDS = ['id', 'type', 'npcQuestId', 'count', 'status', 'data1', 'data2'];
const QUEST_OBJECT_FIELDS = ['type', 'kind', 'count', 'chance', 'minLevel', 'maxLevel'];

const SHORTCUT_SLOTS = 6;

const int = (v) => parseInt(v, 10) || 0;
const num = (v) => Utils.NaN2Zero(Number(v));
const listOf = (v) => (Array.isArray(v) ? v : []);
const valuesOf = (obj, names) => names.map((name) => obj[name]);
// (names, i => value) -> { name: value }
const record = (names, valueOf) =>
    Object.fromEntries(names.map((name, i) => [name, valueOf(name, i)]));

// ---- The account: [username, sessionHash, gems, looks, ...] ----
// Loaded with the account's admin flag in fifth place, saved with its gold.

function loadUser(world, connection, [username, , gems, looks, admin]) {
    const user = {
        name: username,
        world,
        conn: connection,
        // (never NaN: the userserver refuses a save without a number here)
        gems: int(gems),
        // ADMIN: the account-level "admin" flag from Redis (u:<username>
        // admin=1). Missing (older userserver) = not an admin.
        admin: parseInt(admin, 10) === 1,
        looks: Utils.Base64ToBinArray(looks || '', AppearanceData.Data.length)
    };
    // The looks are passed through as stored; the starter looks are always
    // owned (a new account arrives with none).
    for (const index of AppearanceData.STARTER_LOOKS) user.looks[index] = 1;
    return user;
}

function saveUser(player) {
    const user = player.user;
    return [
        user.name,
        null, // the session hash: the userserver's own business
        Number(user.gems),
        Utils.BinArrayToBase64(user.looks),
        // The account's shared bank gold.
        player.items.gold[1]
    ];
}

// ---- Where they are ----

// Players come back where they were when they left -- or, if there is no
// such place (a new character, a map that has been changed since), on the
// start map. The saved position is the map's base index and a full-map
// position (map/mapgroup.js toSavedPosition()), so it still means the same
// spot after the map is split differently; fromSavedPosition() finds the part
// holding it (and still reads older saves: a part's own index and coordinates).
function loadPosition(player, map) {
    const { mapIndex, x, y, orientation } = map || {};
    const world = player.world;
    const saved = fromSavedPosition(world.maps, mapIndex, x, y);
    const usable =
        saved && saved.map.isReady && saved.x > 0 && saved.y > 0 &&
        !saved.map.isCollidingPoint(saved.x, saved.y);
    player.returnTo = usable ? saved : null;
    // Loading the stats can already send HP/EP changes to the player's map
    // (sendChangePoints), so it must be a real one.
    player.map = usable ? saved.map : world.getStartMap();
    player.mapIndex = player.map.index;
    player.x = usable ? saved.x : 0;
    player.y = usable ? saved.y : 0;
    player.orientation = parseInt(orientation, 10);
}

function savePosition(player) {
    const [mapIndex, x, y] = toSavedPosition(player.map, player.x, player.y);
    return {
        mapIndex: num(mapIndex),
        x: num(x),
        y: num(y),
        orientation: num(player.orientation)
    };
}

// ---- Experience, stats, skills ----

function loadExp(player, exps) {
    for (const name of EXP_FIELDS) player.stats.exp[name] = int((exps || {})[name]);
    player.level = Types.getLevel(player.stats.exp.base);
}

// Stats that don't fit the level (stat point rules: Types.STAT_POINTS_LEVEL
// etc. in shared/js/gametypes.js) are reset, giving the player all their points
// back to assign. So are those saved under the old rules (levels 1-9
// auto-assigned, free points only from level 10): most have the wrong total
// anyway, and for the rest energy is the sure sign. Players can't assign it
// (playerhandler.js handleStatAdd()), so it's always exactly the default for
// the level under the current rules -- the old rules left it at 2 * level (up
// to 18).
function loadStats(player, saved) {
    let stats = valuesOf(saved || {}, STAT_FIELDS).map((v) => parseInt(v, 10));
    const defaults = Types.defaultStatsForLevel(player.level);
    const total = stats.reduce((a, b) => a + b, 0);
    const energy = STAT_FIELDS.indexOf('energy');
    // Told in chat once they're in the world (player.js
    // sendStatsResetNotice()). Saved with the rest of the player, so it only
    // happens once.
    player.statsResetNotice =
        total !== Types.statTotalForLevel(player.level) ||
        stats[energy] !== defaults[energy];
    if (player.statsResetNotice) stats = defaults;
    STAT_FIELDS.forEach((name, i) => (player.stats[name] = stats[i]));
}

function loadSkills(player, saved) {
    const skills = listOf(saved).slice();
    // One skill alone is a placeholder, not a skill's XP.
    if (skills.length === 1) skills.length = 0;
    // Saves only hold the skills that existed when they were made -- any newer
    // ones (e.g. Vampyrism) start at 0.
    while (skills.length < SkillData.Skills.length) skills.push(0);
    player.skillHandler.setSkills(player, skills);
}

// ---- Quests ----

// [{ id, type, npcQuestId, count, status, data1, data2, object?, object2? }]
// with each quest object { type, kind, count, chance, minLevel, maxLevel }.
function loadQuests(player, saved) {
    for (const rec of listOf(saved)) {
        try {
            if (!rec || typeof rec !== 'object') continue;
            const quest = new Quest(valuesOf(rec, QUEST_FIELDS));
            for (const key of ['object', 'object2'])
                if (rec[key]) quest[key] = getQuestObject(valuesOf(rec[key], QUEST_OBJECT_FIELDS));
            quest.data = Object.hasOwn(QuestData.Data, quest.id)
                ? QuestData.Data[quest.id]
                : null;
            // The monster levels that count are the quest's own as they are now
            // (shared/data/quests.json), so correcting them there also helps
            // players who already have the quest.
            for (const key of ['object', 'object2'])
                if (quest[key] && quest.data && quest.data[key])
                    quest[key].level = [...quest.data[key].level];
            player.quests.quests.push(quest);
        } catch (err) {
            console.warn(err.stack);
        }
    }
}

function saveQuests(player) {
    const quests = [];
    for (const quest of player.quests.quests) {
        if (
            !quest ||
            quest.status === Types.QuestStatus.COMPLETE ||
            Object.keys(quest).length === 0
        )
            continue;
        const values = quest.toArray();
        const rec = record(QUEST_FIELDS, (name, i) => Utils.NaN2Zero(values[i]));
        for (const key of ['object', 'object2']) {
            if (!quest[key]) continue;
            const parts = quest[key].toArray(quest[key]);
            rec[key] = record(QUEST_OBJECT_FIELDS, (name, i) => int(parts[i]));
        }
        quests.push(rec);
    }
    return quests;
}

// { quest id: { npcid } }. The oldest format, an array, had nothing usable.
function loadCompleteQuests(player, saved) {
    const complete = saved && !Array.isArray(saved) ? saved : {};
    for (const id in complete) if (!Number(id)) delete complete[id];
    player.quests.completeQuests = complete;
}

// ---- Tutorial tips seen ----

// ["TUTORIAL_1", ...] (quests/tutorial.js). A userserver from before this field
// sends none, and would refuse a whole save that had it: the tips are then only
// remembered until the player leaves.
function loadTutorialTips(player, saved) {
    player.tips.seen = new Set(listOf(saved).filter((key) => typeof key === 'string'));
    player.tips.saved = saved !== undefined;
}

const saveTutorialTips = (player) =>
    player.tips.saved ? { tutorialTips: [...player.tips.seen] } : {};

// ---- Achievements ----

// [{ index, total, xpPaid }] -- running totals and the XP given for each so
// far. Older records ({ index, total }, { index, rank, count }) are filled in
// (shared/js/achievementtotals.js). One per achievement, in order; any the save
// doesn't have start at 0.
function loadAchievements(player, saved) {
    const achievements = getInitAchievements();
    for (const a of listOf(saved).map(toAchievementTotal)) {
        if (a && a.index < achievements.length)
            achievements[a.index] = getSavedAchievement([a.index, a.total, a.xpPaid]);
    }
    player.achievements.push(...achievements);
}

function saveAchievements(player) {
    return player.achievements.map((achievement) => {
        const values = achievement.toRedis(achievement);
        return record(['index', 'total', 'xpPaid'], (name, i) => num(values[i]));
    });
}

// ---- Items ----

// [{ slot, kind, count, durability, durabilityMax, experience }] (saved by
// the stores' own toItemList()).
function loadItems(saved) {
    const items = [];
    for (const rec of listOf(saved)) {
        if (!rec || typeof rec !== 'object') continue;
        const item = new ItemRoom(
            valuesOf(rec, ['kind', 'count', 'durability', 'durabilityMax', 'experience'])
                .map((v) => parseInt(v, 10))
        );
        item.slot = parseInt(rec.slot, 10);
        items.push(item);
    }
    return items;
}

function loadStores(player, inventory, bank, equipment) {
    const items = player.items;
    items.inventory = new Inventory(player, loadItems(inventory));
    items.itemStore[0] = items.inventory;
    items.bank = new Bank(player, loadItems(bank));
    items.itemStore[1] = items.bank;
    const worn = new Equipment(player, loadItems(equipment));
    // The weapon decides how far the player can reach.
    worn.setItem = function (index, item) {
        const res = worn._setItem(index, item);
        player.setRange();
        return res;
    };
    items.equipment = worn;
    items.itemStore[2] = worn;
}

// ---- Hotbar ----

// { slot: [slot, type, item kind or skill index] }, or in older saves a list
// of those.
function loadShortcuts(player, saved) {
    const entries = Array.isArray(saved)
        ? saved.filter(Boolean).map((shortcut) => [shortcut[0], shortcut])
        : Object.entries(saved || {});
    for (const [slot, shortcut] of entries)
        if (shortcut && !(slot >= SHORTCUT_SLOTS)) player.shortcuts[slot] = shortcut;
}

// ---- The character: { name, map, stats, exps, gold, ... } ----

function loadInfo(player, info) {
    loadPosition(player, info.map);
    const sprites = { ...DEFAULT_SPRITES, ...info.sprites };
    player.sprites = valuesOf(sprites, SPRITE_FIELDS).map((v) => parseInt(v, 10));
    player.colors = listOf(info.colors).slice();
    loadExp(player, info.exps);
    // [own gold, the account's shared bank gold]
    player.items.gold[0] = int(info.gold);
    player.items.gold[1] = int(info.bankGold);
    player.isDead = false;

    const { pvpKills, pvpDeaths } = info.pStats || {};
    player.pStats = [int(pvpKills), int(pvpDeaths)];
    loadStats(player, info.stats);
    loadCompleteQuests(player, info.completeQuests);
    loadTutorialTips(player, info.tutorialTips);

    player.setHpMax();
    player.setEpMax();
    player.resetBars();
    player.setMoveRate(500);

    loadSkills(player, info.skills);
    loadShortcuts(player, info.shortcuts);
    player.nextAttackTime = 0;

    // Today's daily tasks, or a new day's (world/dailytasks.js) -- after the
    // level they are sized for.
    player.daily.load(info.daily || null);
    // Set by the userserver only for a character that was just created
    // (its world/playerloading.js); never saved back.
    player.isNewCharacter = info.created === 1;
}

function saveInfo(player) {
    const exp = player.stats.exp;
    return {
        name: player.name,
        map: savePosition(player),
        stats: record(STAT_FIELDS, (name) => num(player.stats[name])),
        exps: record(EXP_FIELDS, (name) => num(exp[name])),
        // Their own; the account's shared gold is saved with the account.
        gold: player.items.gold[0],
        skills: player.skills.map((skill) => num(skill.skillXP)),
        pStats: {
            pvpKills: num(player.pStats[0]),
            pvpDeaths: num(player.pStats[1])
        },
        sprites: record(SPRITE_FIELDS, (name, i) => num(player.sprites[i])),
        colors: player.colors.slice(0, 2),
        shortcuts: player.shortcuts,
        completeQuests: player.quests.completeQuests,
        ...saveTutorialTips(player),
        // Today's daily tasks and their progress (world/dailytasks.js).
        daily: player.daily.toSave()
    };
}

// ---- Both ways ----

// The player for a character the userserver sent, not in the world yet.
// `connection` stands in for the client's own until they log in
// (Player.setConnection()).
export function createPlayer(world, connection, playerName, data) {
    const [userInfo, info, quests, achievements, inventory, bank, equipment] = data;
    const user = loadUser(world, connection, userInfo);
    const player = new Player(world, user, connection);
    world.playerCallback.setCallbacks(player);

    player.name = playerName;
    // ADMIN: unlocks the admin chat commands (packets/admincommands.js), and
    // makes this player untouchable by mobs and unable to attack (see
    // mobaggro.js, mobai.js, player.js onDamage, combathandler.js
    // canAttackTarget, skillactionhandler.js). An admin can switch it off and
    // on for the session with "/setadmin off|on"; isAdminAccount stays.
    player.isAdmin = player.isAdminAccount = user.admin;
    if (user.admin) console.info('ADMIN logged in: ' + user.name + ' / ' + playerName);

    loadInfo(player, info || {});
    loadQuests(player, quests);
    loadAchievements(player, achievements);
    loadStores(player, inventory, bank, equipment);
    return player;
}

// What WU_SAVE_PLAYER_DATA carries for a player.
export function playerSaveData(player) {
    return [
        saveUser(player),
        saveInfo(player),
        saveQuests(player),
        saveAchievements(player),
        ...player.items.itemStore.slice(0, 3).map((store) => store.toItemList())
    ];
}
