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
import { Utils } from '../core/common.js';
import { toAchievementTotal, toAchievementRankCount } from '../../shared/js/achievementtotals.js';


// JSON STORAGE FORMAT (storage format 2).
//
// Game data is JSON end to end: the gameserver sends named objects (see
// gameserver/js/entity/player/playerpersistence.js), the userserver stores each
// one in Redis with JSON.stringify(), and loads hand back JSON.parse() of it.
// This file holds the shapes, and the readers for data still in format 1
// (comma-joined text, arrays of arrays, a base64 bit set), so such records
// still load and migrations/readableformat.js can convert them -- and convert
// them back for a rollback.
//
// Each codec has:
//   isStored(raw)    -> true if `raw` is already JSON in the new shape
//   read(raw)        -> the object (new or old format); null if missing
//   write(obj)       -> the string to store
//   fromLegacy(raw)  -> old-format text -> object
//   toLegacy(obj)    -> object -> old-format text (rollback only)
// Nothing is dropped converting old data: a value with more positions than
// there are names keeps the rest in "extra", and a value that isn't a plain
// number keeps its exact text, so toLegacy(fromLegacy(x)) === x. (The exception
// is the energy stat there was once, see statsCodec.)
//
// Shapes (p:<playerName> fields, and the same objects on the wire):
//   map          {"mapIndex":3,"x":120,"y":44,"orientation":2}
//   stats        {"attack":18,"defense":18,"health":18,"luck":18,"free":5}
//   exps         {"base":1200,"attack":40,...,"logging":0,"mining":0}
//   skills       [0,0,0,0,0,0,0]                    (skill XP by skill index)
//   pStats       {"pvpKills":3,"pvpDeaths":1}
//   sprites      {"armor":77,"weapon":0,"archerArmor":151,"archerWeapon":50}
//   colors       [0,0]
//   shortcuts    {"0":[0,1,34],...}                 (the same in format 1)
//   completeQuests {"<questId>":{...},...}          (the same in format 1)
//   daily        {"day":"2026-12-18","tasks":[{"kind":"kill","target":30,
//                 "progress":12,"xp":40,"gold":125}, ...]}  (daily tasks)
//   tutorialTips ["TUTORIAL_1",...]                 (tutorial tips seen)
//   inventory, equipment, bank, inventory_overflow
//                [{"slot":0,"kind":12,"count":1,"durability":900,
//                  "durabilityMax":900,"experience":0}, ...]
//   newquests    [{"id":..,"type":..,"npcQuestId":..,"count":..,"status":..,
//                  "data1":..,"data2":..,"object":{"type":..,"kind":..,
//                  "count":..,"chance":..,"minLevel":..,"maxLevel":..},
//                  "object2":{...}}, ...]
//   achievements [{"index":0,"total":35,"xpPaid":70}, ...]   running total per
//                achievement and the XP given for it so far; the rank is worked
//                out from the total (shared/js/achievementtotals.js). Older
//                saves hold {"index","rank","count"} (count = progress in the
//                rank) or {"index","total"}: read() fills them in, and
//                migrations/achievementtotals.js rewrites them.
// u:<username>:
//   players      ["Alice","Bob"]
//   ipAddresses  ["1.2.3.4","5.6.7.8"]   the last 20 logged in from, latest last
//   appearances  [0,50,77,151]   owned appearance indices (format 1: the
//                                 base64 "looks_b64", as still on the wire)
//   bank         item list as above
// gs:auctions-<world>  (JSON string; format 1: the gs:auction-<world> set)
//   [{"seller":"Alice","price":500,"item":{"kind":12,"count":1,
//     "durability":900,"durabilityMax":900,"experience":0}}, ...]
// gs:looks-<world> "prices"   [0,500,500,...]   (price by appearance index)
// Bans (us:userbans hash, username -> end time) are plain values; on the wire
// they are {"username":"bob","banTime":1760000000000}.

export const STORAGE_FORMAT_VERSION = 2;

// Redis key that records which storage format the data is in.
export const STORAGE_FORMAT_KEY = 'migrations:storage_format';

export const appearancesField = 'appearances';
export const legacyLooksField = 'looks_b64';

export const auctionsKey = (worldKey) => 'gs:auctions-' + worldKey;
export const legacyAuctionsKey = (worldKey) => 'gs:auction-' + worldKey;

// ------------------------------------------------------------- helpers

const startsWith = (raw, open) =>
    typeof raw === 'string' && raw.length > 0 && raw[0] === open;

export const parseJson = (raw) => {
    if (typeof raw !== 'string') return undefined;
    try {
        return JSON.parse(raw);
    } catch (e) {
        return undefined;
    }
};

export const isPlainObject = (v) =>
    v !== null && typeof v === 'object' && !Array.isArray(v);

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

// "12" -> 12, but only when turning it back into text gives "12" again, so
// "007", "1e3", "" or "123abc" keep their exact text.
const toValue = (v) => {
    if (typeof v !== 'string' || v === '') return v;
    const n = Number(v);
    return Number.isFinite(n) && String(n) === v ? n : v;
};

const splitCsv = (csv) => (csv === '' ? [] : String(csv).split(','));

const joinCsv = (values) =>
    values.map((v) => (v === null || v === undefined ? '' : String(v))).join(',');

// Positional array -> { name: value, ..., extra: [...] }.
export const toNamed = (names, values) => {
    const obj = {};
    const n = Math.min(names.length, values.length);
    for (let i = 0; i < n; i++) obj[names[i]] = values[i];
    if (values.length > names.length) obj.extra = values.slice(names.length);
    return obj;
};

// { name: value, ... } -> positional array. Stops at the first missing name,
// so a short old value (e.g. 4 exps instead of 10) keeps its length.
export const fromNamed = (names, obj) => {
    const out = [];
    if (!isPlainObject(obj)) return out;
    for (const name of names) {
        if (!has(obj, name)) return out;
        out.push(obj[name]);
    }
    if (Array.isArray(obj.extra)) out.push(...obj.extra);
    return out;
};

// Shared read/write for every codec: new-format JSON is parsed as it is,
// anything else goes through fromLegacy().
function codec(spec) {
    return Object.assign(
        {
            read(raw) {
                if (raw === null || raw === undefined) return null;
                if (this.isStored(raw)) return parseJson(raw);
                return this.fromLegacy(raw);
            },
            write(obj) {
                return JSON.stringify(obj);
            }
        },
        spec
    );
}

// ------------------------------------------------- comma-joined records

// An object with these names; in format 1, a comma-joined record with the same
// meaning per position.
function namedRecord(names) {
    return codec({
        names,
        isStored: (raw) => startsWith(raw, '{') && isPlainObject(parseJson(raw)),
        fromLegacy: (csv) => toNamed(names, splitCsv(csv).map(toValue)),
        toLegacy: (obj) => joinCsv(fromNamed(names, obj)),
        // Any format -> positional values (for migrations/leaderboard).
        toArray(raw) {
            const obj = this.read(raw);
            return obj === null ? null : fromNamed(names, obj);
        }
    });
}

// Was a comma-joined list where every position means the same thing; now a
// JSON array.
function list(valueOf) {
    return codec({
        isStored: (raw) => startsWith(raw, '[') && Array.isArray(parseJson(raw)),
        fromLegacy: (csv) => splitCsv(csv).map(valueOf),
        toLegacy: (arr) => joinCsv(Array.isArray(arr) ? arr : []),
        toArray(raw) {
            const arr = this.read(raw);
            return Array.isArray(arr) ? arr.map(valueOf) : [];
        }
    });
}

export const MAP_FIELDS = ['mapIndex', 'x', 'y', 'orientation'];
export const STAT_FIELDS = ['attack', 'defense', 'health', 'luck', 'free'];
// In format 1, when there was an energy stat too.
const LEGACY_STAT_FIELDS = ['attack', 'defense', 'health', 'energy', 'luck', 'free'];
export const EXP_FIELDS = [
    'base', 'attack', 'defense', 'move', 'sword',
    'bow', 'hammer', 'axe', 'logging', 'mining'
];
export const PSTAT_FIELDS = ['pvpKills', 'pvpDeaths'];
// gameserver player.js setSprite(): 0/1 = armor/weapon, 2/3 = the archer's.
export const SPRITE_FIELDS = ['armor', 'weapon', 'archerArmor', 'archerWeapon'];

export const mapCodec = namedRecord(MAP_FIELDS);
export const hasEnergy = (stats) => isPlainObject(stats) && has(stats, 'energy');
export const statsCodec = Object.assign(namedRecord(STAT_FIELDS), {
    fromLegacy: (csv) => toNamed(LEGACY_STAT_FIELDS, splitCsv(csv).map(toValue)),
    // Never with energy: migrations/energystat.js took it out of every record, and
    // an old failed save that is stored again mustn't bring it back.
    write(obj) {
        const stats = isPlainObject(obj) ? { ...obj } : obj;
        if (hasEnergy(stats)) delete stats.energy;
        return JSON.stringify(stats);
    },
    // For a gameserver that has energy, which resets a character without the
    // right amount: as much as each other stat gets from the levels (2 a level,
    // up to 8), worked out from the total.
    toLegacy(obj) {
        const total = fromNamed(STAT_FIELDS, obj).reduce((sum, v) => sum + Number(v), 0);
        const energy = Math.min(8, Math.floor(total / 4));
        return joinCsv(fromNamed(LEGACY_STAT_FIELDS, { energy, ...obj }));
    }
});
export const expsCodec = namedRecord(EXP_FIELDS);
export const pStatsCodec = namedRecord(PSTAT_FIELDS);
export const spritesCodec = namedRecord(SPRITE_FIELDS);
export const skillsCodec = list(toValue);
export const colorsCodec = list(toValue);
export const pricesCodec = list(toValue);
// Player names and IP addresses always stay text.
export const nameListCodec = list((v) => String(v));
export const ipListCodec = nameListCodec;

// Fields that were always JSON text (shortcuts, completeQuests). An
// unreadable value loads as `fallback`.
function jsonValue(fallback) {
    return codec({
        isStored: (raw) => parseJson(raw) !== undefined,
        read(raw) {
            if (raw === null || raw === undefined) return null;
            const v = parseJson(raw);
            return v === undefined ? fallback() : v;
        },
        fromLegacy: () => fallback(),
        toLegacy: (obj) => JSON.stringify(obj)
    });
}
export const shortcutsCodec = jsonValue(() => ({}));
export const completeQuestsCodec = jsonValue(() => ({}));
// Today's daily tasks: {"day":"2026-12-18","tasks":[{"kind":"kill","target":30,
// "progress":12,"xp":40,"gold":125}, ...]} (gameserver world/dailytasks.js).
export const dailyCodec = jsonValue(() => null);
// The tutorial tips seen: ["TUTORIAL_1", ...] (gameserver quests/tutorial.js).
export const tutorialTipsCodec = jsonValue(() => []);

// ------------------------------------------------------------- items

// gameserver itemroom.js toArray(): [slot, kind, count, durability,
// durabilityMax, experience].
export const ITEM_FIELDS = ['slot', 'kind', 'count', 'durability', 'durabilityMax', 'experience'];

export const itemsCodec = codec({
    isStored(raw) {
        if (!startsWith(raw, '[')) return false;
        const arr = parseJson(raw);
        // An empty list looks the same in both formats.
        return Array.isArray(arr) && (arr.length === 0 || arr.some(isPlainObject));
    },
    // Old: JSON array of arrays. An unreadable value loads as an empty list,
    // as it always has.
    fromLegacy(raw) {
        const arr = parseJson(raw);
        if (!Array.isArray(arr)) return [];
        return arr.map((row) => (Array.isArray(row) ? toNamed(ITEM_FIELDS, row) : row));
    },
    toLegacy(items) {
        return JSON.stringify(this.objectsToRows(items));
    },
    read(raw) {
        if (raw === null || raw === undefined || raw === '') return [];
        if (this.isStored(raw)) return parseJson(raw);
        return this.fromLegacy(raw);
    },
    objectsToRows: (items) =>
        (Array.isArray(items) ? items : []).map((it) =>
            isPlainObject(it) ? fromNamed(ITEM_FIELDS, it) : it
        ),
    // Any format -> rows ([slot, kind, ...] arrays) for the migrations, or
    // null when the value isn't a JSON array at all.
    toRows(raw) {
        if (raw === null || raw === undefined || raw === '') return [];
        const arr = parseJson(raw);
        if (!Array.isArray(arr)) return null;
        return this.objectsToRows(arr);
    },
    fromRows(rows) {
        return JSON.stringify(
            rows.map((row) => (Array.isArray(row) ? toNamed(ITEM_FIELDS, row) : row))
        );
    }
});

// ------------------------------------------------------------- quests

// gameserver quest.js -- 7 values, then up to two quest objects of 6 values
// each (getQuestObject()).
export const QUEST_FIELDS = ['id', 'type', 'npcQuestId', 'count', 'status', 'data1', 'data2'];
export const QUEST_OBJECT_FIELDS = ['type', 'kind', 'count', 'chance', 'minLevel', 'maxLevel'];

const questFromCsv = (csv) => {
    const values = splitCsv(csv).map(toValue);
    const quest = toNamed(QUEST_FIELDS, values.slice(0, QUEST_FIELDS.length));
    let rest = values.slice(QUEST_FIELDS.length);
    for (const key of ['object', 'object2']) {
        if (rest.length < QUEST_OBJECT_FIELDS.length) break;
        quest[key] = toNamed(QUEST_OBJECT_FIELDS, rest.slice(0, QUEST_OBJECT_FIELDS.length));
        rest = rest.slice(QUEST_OBJECT_FIELDS.length);
    }
    if (rest.length > 0) quest.extra = rest;
    return quest;
};

const questToCsv = (quest) => {
    const values = [];
    for (const name of QUEST_FIELDS) {
        if (!has(quest, name)) break;
        values.push(quest[name]);
    }
    for (const key of ['object', 'object2']) {
        if (isPlainObject(quest[key])) values.push(...fromNamed(QUEST_OBJECT_FIELDS, quest[key]));
    }
    if (Array.isArray(quest.extra)) values.push(...quest.extra);
    return joinCsv(values);
};

export const questsCodec = codec({
    isStored(raw) {
        if (!startsWith(raw, '[')) return false;
        const arr = parseJson(raw);
        return Array.isArray(arr) && (arr.length === 0 || arr.some(isPlainObject));
    },
    // Old: JSON array of comma-joined quest strings.
    fromLegacy(raw) {
        const arr = parseJson(raw);
        if (!Array.isArray(arr)) return [];
        return arr.filter((q) => typeof q === 'string').map(questFromCsv);
    },
    toLegacy: (quests) =>
        JSON.stringify((Array.isArray(quests) ? quests : []).filter(isPlainObject).map(questToCsv)),
    read(raw) {
        if (raw === null || raw === undefined || raw === '') return [];
        if (this.isStored(raw)) return parseJson(raw);
        return this.fromLegacy(raw);
    }
});

// ------------------------------------------------------------- achievements

// The old comma-joined form (and the JSON before running totals): index,
// rank, count -- repeated. Read into running totals ({ index, total }).
export const ACHIEVEMENT_FIELDS = ['index', 'rank', 'count'];

const achievementTotals = (list) =>
    (Array.isArray(list) ? list : []).map(toAchievementTotal).filter((a) => a !== null);

export const achievementsCodec = codec({
    isStored: (raw) => startsWith(raw, '[') && Array.isArray(parseJson(raw)),
    // Old CSV -> [{ index, rank, count }] (read() makes them totals).
    fromLegacy(csv) {
        const values = splitCsv(csv).map(toValue);
        const out = [];
        for (let i = 0; i < values.length; i += ACHIEVEMENT_FIELDS.length) {
            out.push(toNamed(ACHIEVEMENT_FIELDS, values.slice(i, i + ACHIEVEMENT_FIELDS.length)));
        }
        return out;
    },
    // Totals (or old records) -> the old CSV of index, rank, count (rollback).
    toLegacy(arr) {
        const values = [];
        for (const a of achievementTotals(arr)) {
            values.push(...fromNamed(ACHIEVEMENT_FIELDS, toAchievementRankCount(a)));
        }
        return joinCsv(values);
    },
    // -> [{ index, total, xpPaid }], whichever form was stored.
    read(raw) {
        if (raw === null || raw === undefined || raw === '') return [];
        return achievementTotals(this.isStored(raw) ? parseJson(raw) : this.fromLegacy(raw));
    },
    // Stored as [{ index, total, xpPaid }].
    write(arr) {
        return JSON.stringify(achievementTotals(arr));
    },
    // True for a stored value still in an older form (rank + count records,
    // or totals without the XP given).
    needsConversion(raw) {
        if (!this.isStored(raw)) return raw !== null && raw !== undefined && raw !== '';
        return parseJson(raw).some(
            (a) => a && typeof a === 'object' && (a.total === undefined || a.xpPaid === undefined)
        );
    }
});

// ------------------------------------------------------------- auctions

// gameserver auction.js: seller, price, then the item without its slot.
export const AUCTION_ITEM_FIELDS = ['kind', 'count', 'durability', 'durabilityMax', 'experience'];

export const auctionCodec = {
    // One old record (comma-joined) <-> object.
    fromCsv(csv) {
        const parts = String(csv).split(',');
        return {
            seller: parts[0],
            price: toValue(parts.length > 1 ? parts[1] : ''),
            item: toNamed(AUCTION_ITEM_FIELDS, parts.slice(2).map(toValue))
        };
    },
    toCsv(rec) {
        const values = [rec.seller, rec.price];
        if (isPlainObject(rec.item)) values.push(...fromNamed(AUCTION_ITEM_FIELDS, rec.item));
        return joinCsv(values);
    },
    // Stored JSON string -> array of auction objects ([] if unreadable).
    read(raw) {
        const arr = parseJson(raw);
        return Array.isArray(arr) ? arr.filter(isPlainObject) : [];
    },
    write: (auctions) => JSON.stringify(auctions || [])
};

// ------------------------------------------------------------- appearances

// The wire (and the old "looks_b64" field) holds one bit per appearance,
// packed and base64-encoded (shared/js/utils.js BinArrayToBase64). Stored as
// the list of owned appearance indices instead.
export const appearancesCodec = {
    isStored: (raw) => startsWith(raw, '[') && Array.isArray(parseJson(raw)),
    // base64 -> stored list.
    encode(b64) {
        if (b64 === null || b64 === undefined) return b64;
        const bits = Utils.Base64ToBinArray(String(b64));
        const owned = [];
        for (let i = 0; i < bits.length; i++) if (bits[i]) owned.push(i);
        return JSON.stringify(owned);
    },
    // stored list (or an old base64 value) -> base64.
    decode(raw) {
        if (!this.isStored(raw)) return raw;
        const owned = parseJson(raw)
            .map((v) => Number(v))
            .filter((v) => Number.isInteger(v) && v >= 0);
        // Only as many bits as the highest owned item needs: the gameserver
        // pads to its own appearance count when it decodes.
        const len = owned.length ? Math.max(...owned) + 1 : 0;
        const bits = new Uint8Array(len);
        for (const i of owned) bits[i] = 1;
        return Utils.BinArrayToBase64(bits);
    }
};

// The account's appearance bit set (base64, wire format) from whichever of
// "appearances" / "looks_b64" the record has; null if neither.
export function userLooksFromStored(appearances, looksB64) {
    if (appearances !== null && appearances !== undefined) {
        return appearancesCodec.decode(appearances);
    }
    return looksB64 === undefined ? null : looksB64;
}

// ----------------------------------------------------- field tables

export const PLAYER_FIELD_CODECS = {
    map: mapCodec,
    stats: statsCodec,
    exps: expsCodec,
    skills: skillsCodec,
    pStats: pStatsCodec,
    sprites: spritesCodec,
    colors: colorsCodec,
    inventory: itemsCodec,
    equipment: itemsCodec,
    bank: itemsCodec,
    inventory_overflow: itemsCodec,
    newquests: questsCodec,
    achievements: achievementsCodec
};

// Converted by migrations/readableformat.js (appearances is handled there on its
// own, since it moves between two fields).
export const USER_FIELD_CODECS = {
    players: nameListCodec,
    ipAddresses: ipListCodec,
    bank: itemsCodec
};

// HGETALL u:<username> -> the same record with players/ipAddresses as
// arrays, "bank" as an item list and the appearance set as base64
// "looks_b64" (the wire format).
export function userRecordFromStored(record) {
    if (!record || typeof record !== 'object') return record;
    const out = Object.assign({}, record);
    out.players = nameListCodec.toArray(record.players);
    out.ipAddresses = ipListCodec.toArray(record.ipAddresses);
    if (record.bank !== undefined) out.bank = itemsCodec.read(record.bank);
    out[legacyLooksField] = userLooksFromStored(record[appearancesField], record[legacyLooksField]);
    if (out[legacyLooksField] === null) delete out[legacyLooksField];
    delete out[appearancesField];
    return out;
}
