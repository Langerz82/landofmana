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

// The gameserver <-> userserver protocol, described once and used by both
// ends:
//   - WU_* messages (gameserver -> userserver)
//   - UW_* messages (userserver -> gameserver)
//
// The SENDER checks every message it sends (and logs a mismatch, naming the
// message and the field) and the RECEIVER checks every message before
// handling it. So a change made on one side only shows up immediately as an
// error on the side that made it, instead of as a silently rejected packet
// on the other.
//
// Usage (each server, once -- Zod is passed in because shared/server can't
// import npm packages, see ../README.md):
//
//     import { z } from 'zod';
//     import { createWorldUserProtocol } from '../shared/server/protocol/worlduser.js';
//     const protocol = createWorldUserProtocol(z);
//     protocol.check(message)          // -> { ok, known, name, reason }
//
// `message` is a whole wire message: [type, ...fields].
//
// Each message's shape is either a Zod schema for its fields (the message
// minus its type), or a function(fields) returning null when valid and a
// reason string when not, for messages whose reasons are clearer reported
// step by step (WU_SAVE_PLAYER_DATA) or that need extra work (WU_SAVE_GUILDS
// parses its JSON).

import Types from '../../js/gametypes.js';
import Appearances from '../../data/appearance.json' with { type: 'json' };

const UM = Types.UserMessages;

// ----------------------------------------------------------------------------
// Limits. Exported so userserver/js/format.js (the client channel) uses the
// same account/player-name bounds.
// ----------------------------------------------------------------------------
export const LIMITS = {
    usernameLenMin: 2,
    usernameLenMax: 16,
    playerNameLenMin: 2,
    playerNameLenMax: 16,

    itemKindMax: 2000,
    itemNumberMax: 100,
    itemDurabilityMax: 1000,
    itemExperienceMax: 9999999,
    itemPriceMax: 99999999,
    auctionEntriesMax: 9999,
    // WU_SAVE_GUILDS: the whole world's guild list as one JSON string. Keep in
    // step with gameserver/js/world/guildmanager.js's GUILDS_JSON_MAX.
    guildsJsonMax: 600000,
    guildNameLenMax: 32,
    guildMembersMax: 100,

    achievementIndexMax: 99,
    achievementRankMax: 10,
    // A cumulative counter like XP or gold: a long-lived player's count can
    // pass six digits, and one field over its cap rejects the whole save.
    achievementCountMax: 999999999,

    // map index = map number x 100 + sub-index (gameserver map/mapmanager.js).
    mapsCountMax: 10000,
    mapCoordsMax: 16384,
    orientationsMax: 4,

    // Quests in progress at once, progress in one quest (e.g. items held), and
    // quests completed ever. One field over its limit gets the whole save
    // refused, so these are far above what the game can reach -- they used
    // to share one limit of 99, and there are hundreds of quests.
    questsOpenMax: 1000,
    questProgressMax: 99999,
    completeQuestsMax: 20000,
    // Tutorial tips seen (lang.json keys): far more than there are.
    tutorialTipsMax: 200,
    tutorialTipLenMax: 60,
    questIdMax: 999999999999999,
    questTypeMax: 9,
    questStatusMax: 5,
    // Quest object "type": highest value used in shared/data/quests.json.
    questObjectTypeMax: 10,
    questObjectKindMax: 999,
    questObjectCountMax: 999,
    questObjectChanceMax: 2000,
    questObjectLevelMax: 999,

    shortcutIndexMax: 8,
    shortcutTypeMax: 2,
    // An item kind or a skill index: same limit as itemKindMax, which is what
    // the gameserver accepts in CW_SHORTCUT.
    shortcutTypeIdMax: 2000,

    playerColorsMaxLen: 6,
    playerSpritesMax: 999,
    playerPVPStatsMax: 999999,
    playerXpMax: 999999999,
    playerSkillXpMax: 999999999,
    playerStatPointsMax: 1000,
    playerStatFreePointsMax: 6000,
    playerGoldMax: 999999999,
    // Matches database/databaselogic.js's gemsMax.
    gemsMax: 999999999,
    // The session hash stored with a save (message[1][0][1]).
    sessionHashLen: 120,

    worldNameLenMin: 2,
    worldNameLenMax: 16,
    worldUsersCountMin: 2,
    worldUsersCountMax: 1000,
    userServerPasswordLenMin: 10,
    userServerPasswordLenMax: 128,
    worldKeyLenMin: 2,
    worldKeyLenMax: 16,
    serverAddressLenMin: 7,
    serverAddressLenMax: 99,
    serverPortMin: 1024,
    serverPortMax: 65535,
    // "ws" .. "https"
    serverProtocolLenMin: 2,
    serverProtocolLenMax: 5,

    // Appearance items (shared/data/appearance.json; the gameserver's test
    // suite checks it stays within this). Bounds the price list and the looks
    // bit string below.
    playerLooksTotal: Appearances.length,
    // Highest price of one look (each sale raises it; gameserver
    // itemactionhandler.js stops there).
    playerLooksTotalCost: 99999,

    // How long the one-time key for a loaded character stays valid if the
    // client never uses it. Until then the userserver keeps the account from
    // entering another world.
    loginKeyTtlMs: 2 * 60 * 1000,
    // How long a gameserver that loses the userserver keeps trying to get back
    // before it shuts down...
    worldReconnectMs: 2 * 60 * 1000,
    // ...and how long the userserver keeps its players marked as in game: longer,
    // since the two ends can notice a dead link up to a minute apart.
    worldHoldMs: 4 * 60 * 1000,

    userBansTotal: 1000,
    banDateMin: 1730000000000,
    banDateMax: 3000000000000
};

// NPC quest ids are mapIndex * 1,000,000 + entity id (gameserver
// constants.js's G_NPC_QUEST_ID_MAP_OFFSET), so the highest possible id is
// just under mapsCountMax * 1,000,000.
LIMITS.questNpcIdMax = LIMITS.mapsCountMax * 1000000 - 1;

// A saved account's "looks": one 0/1 flag per appearance item, packed 8 per
// byte and base64-encoded (Utils.BinArrayToBase64, shared/js/utils.js).
const looksBytes = Math.ceil(LIMITS.playerLooksTotal / 8);
LIMITS.playerLooksMax = Math.ceil((looksBytes * 4) / 3);

// Inventory (type 0), bank (1) and equipment (2) slot counts.
export function itemSlots(type) {
    if (type == 0) return 30;
    if (type == 1) return 96;
    if (type == 2) return 5;
    return 0;
}

// Message type number -> name ("WU_SAVE_PLAYER_DATA"), for log lines.
export function userMessageName(type) {
    for (const name in UM) if (UM[name] === type) return name;
    return 'type ' + type;
}

export function createWorldUserProtocol(z) {
    const L = LIMITS;

    // ------------------------------------------------------------------
    // Field builders (also used by userserver/js/format.js).
    // ------------------------------------------------------------------
    // A real number in [min,max] (z.number() rejects NaN and non-numbers).
    const numberField = (min, max) => z.number().min(min).max(max);
    const optionalNumberField = (min, max) =>
        z.union([z.null(), numberField(min, max)]);
    const stringField = (min, max) => z.string().min(min).max(max);
    const optionalStringField = (min, max) =>
        z.union([z.null(), stringField(min, max)]);
    const arrayField = (element, min, max) => z.array(element).min(min).max(max);
    // Fixed-shape array; z.tuple() enforces the exact length itself.
    const tupleField = (schemas) => z.tuple(schemas);
    // An object with dynamic keys all mapping to the same shaped value.
    const recordField = (valueSchema, maxKeys) =>
        z.record(z.string(), valueSchema).refine(
            (obj) => Object.keys(obj).length <= maxKeys,
            {
                error: (issue) =>
                    `too many keys: ${Object.keys(issue.input).length} > ${maxKeys}`
            }
        );
    // An object with exactly these named fields. Unknown keys are rejected.
    const namedObject = (names, schemaFor) =>
        z.strictObject(
            Object.fromEntries(names.map((name, i) => [name, schemaFor(name, i)]))
        );
    // A failed safeParse()'s error as "which field, and why", e.g.
    // "1.stats.free: Too big: expected number to be <=6000".
    const describeZodError = (error) =>
        error.issues
            .map(
                (issue) =>
                    `${issue.path.length ? issue.path.join('.') : '(root)'}: ${issue.message}`
            )
            .join('; ');

    // ------------------------------------------------------------------
    // Saved game data, as the userserver stores it
    // (userserver database/redis/storageformat.js).
    // ------------------------------------------------------------------
    const itemObject = (slots) =>
        z.strictObject({
            slot: numberField(0, slots),
            kind: numberField(0, L.itemKindMax),
            count: numberField(0, L.itemNumberMax), // stack number / magic number
            durability: numberField(0, L.itemDurabilityMax),
            durabilityMax: numberField(0, L.itemDurabilityMax),
            experience: numberField(0, L.itemExperienceMax)
        });
    const itemList = (type) =>
        arrayField(itemObject(itemSlots(type)), 0, itemSlots(type));

    const questObjectSchema = z.strictObject({
        type: numberField(0, L.questObjectTypeMax),
        kind: numberField(0, L.questObjectKindMax),
        count: numberField(0, L.questObjectCountMax),
        chance: numberField(0, L.questObjectChanceMax),
        minLevel: numberField(0, L.questObjectLevelMax),
        maxLevel: numberField(0, L.questObjectLevelMax)
    });
    const questSchema = z.strictObject({
        id: numberField(0, L.questIdMax),
        type: numberField(0, L.questTypeMax),
        npcQuestId: numberField(0, L.questNpcIdMax),
        count: numberField(0, L.questProgressMax),
        status: numberField(0, L.questStatusMax),
        data1: numberField(0, L.playerXpMax),
        data2: numberField(0, L.playerXpMax),
        object: questObjectSchema.optional(),
        object2: questObjectSchema.optional()
    });

    // One hotbar slot: [slot, type, item kind or skill index].
    const shortcutSchema = tupleField([
        numberField(0, L.shortcutIndexMax),
        numberField(0, L.shortcutTypeMax),
        numberField(0, L.shortcutTypeIdMax)
    ]);
    const completeQuestSchema = z.object({
        npcid: numberField(0, L.questNpcIdMax).nullable().optional()
    });
    const dailySchema = z.strictObject({
        day: stringField(0, 10),
        tasks: arrayField(
            z.strictObject({
                kind: stringField(1, 12),
                target: numberField(1, L.achievementCountMax),
                progress: numberField(0, L.achievementCountMax),
                xp: numberField(0, L.playerXpMax),
                gold: numberField(0, L.playerGoldMax)
            }),
            0,
            10
        )
    });

    const tutorialTipsSchema = arrayField(stringField(1, L.tutorialTipLenMax), 0, L.tutorialTipsMax);

    // The player record (WU_SAVE_PLAYER_DATA message[1][1]).
    const playerInfoSchema = z.strictObject({
        name: stringField(L.playerNameLenMin, L.playerNameLenMax),
        map: z.strictObject({
            mapIndex: numberField(0, L.mapsCountMax),
            x: numberField(0, L.mapCoordsMax),
            y: numberField(0, L.mapCoordsMax),
            orientation: numberField(0, L.orientationsMax)
        }),
        stats: namedObject(
            ['attack', 'defense', 'health', 'luck', 'free'],
            (name) =>
                numberField(
                    0,
                    name === 'free' ? L.playerStatFreePointsMax : L.playerStatPointsMax
                )
        ),
        exps: namedObject(
            ['base', 'attack', 'defense', 'move', 'sword', 'bow', 'hammer', 'axe', 'logging', 'mining'],
            () => numberField(0, L.playerXpMax)
        ),
        gold: numberField(0, L.playerGoldMax),
        skills: arrayField(numberField(0, L.playerSkillXpMax), 0, 100),
        pStats: namedObject(['pvpKills', 'pvpDeaths'], () =>
            numberField(0, L.playerPVPStatsMax)
        ),
        sprites: namedObject(
            ['armor', 'weapon', 'archerArmor', 'archerWeapon'],
            () => numberField(0, L.playerSpritesMax)
        ),
        // colors[0] has always been allowed as short text as well as a number.
        colors: tupleField([
            z.union([
                stringField(0, L.playerColorsMaxLen),
                z.number().refine((n) => String(n).length <= L.playerColorsMaxLen, 'too long')
            ]),
            numberField(0, L.playerColorsMaxLen)
        ]),
        shortcuts: recordField(
            shortcutSchema,
            L.shortcutIndexMax
        ),
        completeQuests: recordField(
            completeQuestSchema,
            L.completeQuestsMax
        ),
        // Today's daily tasks (gameserver world/dailytasks.js). Optional: a
        // gameserver from before daily tasks sends none.
        daily: dailySchema.optional(),
        // The tutorial tips they have seen (gameserver quests/tutorial.js).
        // Optional: a gameserver from before this field sends none.
        tutorialTips: tutorialTipsSchema.optional()
    });

    // [{ index, total, xpPaid }]: one running total per achievement (the rank
    // is worked out from it) and the XP given for it so far
    // (shared/js/achievementtotals.js). The old { index, rank, count } form is
    // still accepted, from a gameserver not yet updated -- the userserver saves
    // it in the new form (storageformat.js).
    const achievementSchema = z.union([
        z.strictObject({
            index: numberField(0, L.achievementIndexMax),
            total: numberField(0, L.achievementCountMax),
            xpPaid: numberField(0, L.achievementCountMax).optional()
        }),
        z.strictObject({
            index: numberField(0, L.achievementIndexMax),
            rank: numberField(0, L.achievementRankMax),
            count: numberField(0, L.achievementCountMax)
        })
    ]);
    const achievementsSchema = arrayField(achievementSchema, 0, L.achievementIndexMax);

    // [username, sessionHash, gems, looks, bankGold] -- gameserver
    // entity/player/playerpersistence.js saveUser().
    const saveUserInfoSchema = tupleField([
        stringField(L.usernameLenMin, L.usernameLenMax),
        optionalStringField(L.sessionHashLen, L.sessionHashLen),
        numberField(0, L.gemsMax),
        stringField(0, L.playerLooksMax),
        numberField(0, L.playerGoldMax)
    ]);

    const auctionSchema = z.strictObject({
        seller: stringField(0, L.playerNameLenMax),
        price: numberField(0, L.itemPriceMax),
        item: z.strictObject({
            kind: numberField(0, L.itemKindMax),
            count: numberField(0, L.itemNumberMax),
            durability: numberField(0, L.itemDurabilityMax),
            durabilityMax: numberField(0, L.itemDurabilityMax),
            experience: numberField(0, L.itemExperienceMax)
        })
    });

    const banSchema = z.strictObject({
        username: stringField(L.usernameLenMin, L.usernameLenMax),
        banTime: numberField(L.banDateMin, L.banDateMax)
    });

    // [id, name, leader, [members...]] (gameserver world/guildmanager.js).
    const guildsSchema = z.array(
        z.tuple([
            z.number().int().min(1),
            stringField(1, L.guildNameLenMax),
            stringField(L.playerNameLenMin, L.playerNameLenMax),
            z.array(stringField(L.playerNameLenMin, L.playerNameLenMax)).min(1).max(L.guildMembersMax)
        ])
    );

    // Runs schema against value; null when valid, else "<what> failed: <why>".
    const fail = (what, schema, value) => {
        const res = schema.safeParse(value);
        return res.success ? null : what + ' failed: ' + describeZodError(res.error);
    };

    // ------------------------------------------------------------------
    // WU: gameserver -> userserver
    // ------------------------------------------------------------------
    const WU = {
        // Sent first on a new link; the userserver only checks the
        // type before handing the link to a WorldHandler.
        [UM.WU_CONNECT_WORLD]: tupleField([]),
        // [] -- end of the saves answering a UW_WORLD_SAVE.
        [UM.WU_WORLD_SAVE_DONE]: tupleField([]),
        // [] -- asks for a save confirmed with UW_WORLD_SAVED.
        [UM.WU_WORLD_SAVE_REQUEST]: tupleField([]),
        // [username, playerName]
        [UM.WU_PLAYER_LOST]: tupleField([
            stringField(L.usernameLenMin, L.usernameLenMax),
            stringField(L.playerNameLenMin, L.playerNameLenMax)
        ]),
        [UM.WU_REJOIN_FAILED]: tupleField([
            stringField(L.usernameLenMin, L.usernameLenMax),
            stringField(L.playerNameLenMin, L.playerNameLenMax)
        ]),

        // [worldName, playerCount, maxPlayers, address, port, password, worldKey]
        [UM.WU_GAMESERVER_INFO]: tupleField([
            stringField(L.worldNameLenMin, L.worldNameLenMax),
            numberField(0, L.worldUsersCountMax),
            numberField(L.worldUsersCountMin, L.worldUsersCountMax),
            stringField(L.serverAddressLenMin, L.serverAddressLenMax),
            numberField(L.serverPortMin, L.serverPortMax),
            stringField(L.userServerPasswordLenMin, L.userServerPasswordLenMax),
            stringField(L.worldKeyLenMin, L.worldKeyLenMax)
        ]),

        // [count, maxCount]
        [UM.WU_UPDATE_PLAYER_COUNT]: tupleField([
            numberField(0, L.worldUsersCountMax),
            numberField(1, L.worldUsersCountMax)
        ]),

        // [status (1 = in, 0 = out), username, playerName]
        [UM.WU_PLAYER_LOGGED_IN]: tupleField([
            numberField(0, 1),
            stringField(L.usernameLenMin, L.usernameLenMax),
            stringField(L.playerNameLenMin, L.playerNameLenMax)
        ]),

        // [[playerName, ...]]
        [UM.WU_SAVE_PLAYERS_LIST]: tupleField([
            arrayField(
                stringField(L.playerNameLenMin, L.playerNameLenMax),
                0,
                L.worldUsersCountMax
            )
        ]),

        // [playerName, protocol, address, port] -- playerName lets the
        // userserver match this to the right pending login.
        [UM.WU_PLAYER_LOADED]: tupleField([
            stringField(L.playerNameLenMin, L.playerNameLenMax),
            stringField(L.serverProtocolLenMin, L.serverProtocolLenMax),
            stringField(L.serverAddressLenMin, L.serverAddressLenMax),
            numberField(L.serverPortMin, L.serverPortMax)
        ]),

        // [prices]: the appearance prices, by appearance index.
        [UM.WU_SAVE_PLAYER_LOOKS]: tupleField([
            arrayField(numberField(0, L.playerLooksTotalCost), 0, L.playerLooksTotal)
        ]),

        // [playerName, gold]
        [UM.WU_ADD_PLAYER_GOLD]: tupleField([
            stringField(L.playerNameLenMin, L.playerNameLenMax),
            numberField(0, L.playerGoldMax)
        ]),

        // [playerName, [userInfo, player, quests, achievements, inventory,
        //  bank, equipment], update (0/1)] -- gameserver
        // user/playerconnection.js savePlayer().
        [UM.WU_SAVE_PLAYER_DATA]: (m) => {
            if (m[0]) {
                const r = fail(
                    'message 0 (player name)',
                    stringField(L.playerNameLenMin, L.playerNameLenMax),
                    m[0]
                );
                if (r) return r;
            }
            const data = m[1];
            if (!Array.isArray(data)) return 'message 1 not an array.';
            if (data.length !== 7) return 'message 1 not length 7.';
            let r;
            if (data[0]) {
                r = fail('message 1.0 (username/hash record)', saveUserInfoSchema, data[0]);
                if (r) return r;
            }
            r =
                fail('player data', playerInfoSchema, data[1]) ||
                fail('quests format', arrayField(questSchema, 0, L.questsOpenMax), data[2]) ||
                fail('achievements format', achievementsSchema, data[3]) ||
                fail('inventory data msg1-4 format', itemList(0), data[4]) ||
                fail('bank data msg1-5 format', itemList(1), data[5]) ||
                fail('equipment data msg1-6 format', itemList(2), data[6]);
            if (r) return r;
            const update = parseInt(m[2]);
            if (!(update === 0 || update === 1)) return 'update not 0 or 1.';
            return null;
        },

        // The world's whole auction list, one entry per field.
        [UM.WU_SAVE_PLAYER_AUCTIONS]: (m) => {
            if (m.length > L.auctionEntriesMax) return 'too many entries.';
            for (let i = 0; i < m.length; i++) {
                const r = fail('entry ' + i, auctionSchema, m[i]);
                if (r) return r + ' record=' + JSON.stringify(m[i]);
            }
            return null;
        },

        // [[{ username, banTime }, ...]]
        [UM.WU_SAVE_USER_BANS]: (m) => {
            const bans = m[0];
            if (!Array.isArray(bans)) return 'message 0 is not an array.';
            if (bans.length > L.userBansTotal) return 'too many entries.';
            for (let i = 0; i < bans.length; i++) {
                const r = fail('entry ' + i, banSchema, bans[i]);
                if (r) return r + ' record=' + JSON.stringify(bans[i]);
            }
            return null;
        },

        // [json]: the guild list (guildsSchema) as one JSON string.
        [UM.WU_SAVE_GUILDS]: (m) => {
            const json = m[0];
            if (m.length !== 1 || typeof json !== 'string' || json.length > L.guildsJsonMax)
                return 'not a JSON string within size.';
            let guilds;
            try {
                guilds = JSON.parse(json);
            } catch (err) {
                return 'invalid JSON.';
            }
            return fail('guild list', guildsSchema, guilds);
        }
    };

    // ------------------------------------------------------------------
    // UW: userserver -> gameserver. Shallower than WU: these carry the
    // userserver's own stored data, and the gameserver's loaders check the
    // records again as they read them.
    // ------------------------------------------------------------------
    const anyArray = z.array(z.any());
    const UW = {
        // [playerName, [userInfo, player, quests, achievements, inventory,
        //  bank, equipment]] -- userInfo is read as data[0][1] (the session
        //  hash) before its own loader runs, so it's checked here.
        [UM.UW_LOAD_PLAYER_DATA]: tupleField([
            z.string(),
            tupleField([
                z.array(z.any()).min(4),
                z.any(),
                z.any(),
                z.any(),
                z.any(),
                z.any(),
                z.any()
            ])
        ]),
        // The stored lists, one entry per field.
        [UM.UW_LOAD_PLAYER_AUCTIONS]: anyArray,
        [UM.UW_LOAD_PLAYER_LOOKS]: anyArray,
        [UM.UW_LOAD_USER_BANS]: anyArray,
        // [] or [1]: 1 = the userserver is shutting down.
        [UM.UW_WORLD_SAVE]: anyArray,
        // No fields are read.
        [UM.UW_WORLD_CLOSE]: anyArray,
        // [ok] -- 1 once every write is done, 0 if the userserver timed out.
        [UM.UW_WORLD_SAVED]: tupleField([z.number().int().min(0).max(1)]),
        // [reason]
        [UM.UW_AUTH_FAILED]: anyArray,
        // [[[name, exp, pk, pd, [achievement totals]], ...]] -- rows are checked
        // in Leaderboard.load().
        [UM.UW_LEADERBOARD]: tupleField([anyArray]),
        // [json] -- '' when nothing is saved yet.
        [UM.UW_LOAD_GUILDS]: tupleField([z.string()]),
        // [[playerName, ...]]
        [UM.UW_PLAYERS_DELETED]: tupleField([anyArray]),
        // [username]
        [UM.UW_KICK_USER]: tupleField([z.string()]),
        // [username]
        [UM.UW_PLAYER_HOLD]: tupleField([z.string()]),
        // [username, playerName, key]
        [UM.UW_PLAYER_REJOIN]: tupleField([z.string(), z.string(), z.string().min(32)])
    };

    const shapes = { ...WU, ...UW };

    // check([type, ...fields]) -> { ok, known, name, reason }.
    // known: false for a type this protocol doesn't describe (ok is false
    // then too; the caller decides what to do with it).
    function check(message) {
        if (!Array.isArray(message) || message.length === 0)
            return { ok: false, known: false, name: '(none)', reason: 'not a message array.' };
        const type = message[0];
        const name = userMessageName(type);
        const shape = shapes[type];
        if (!shape)
            return { ok: false, known: false, name, reason: 'unknown message type ' + type + '.' };
        const fields = message.slice(1);
        const reason =
            typeof shape === 'function' ? shape(fields) : fail('fields', shape, fields);
        return { ok: !reason, known: true, name, reason: reason || '' };
    }

    // Makes `value` fit `schema` by moving out-of-range numbers to the nearest
    // limit; false if something else is wrong with it.
    function clampTo(schema, value) {
        for (let pass = 0; pass < 5; pass++) {
            const res = schema.safeParse(value);
            if (res.success) return true;
            let changed = false;
            for (const issue of res.error.issues) {
                if (issue.path.length === 0) continue;
                const limit =
                    issue.code === 'too_big' ? issue.maximum
                        : issue.code === 'too_small' ? issue.minimum
                            : undefined;
                let parent = value;
                for (const key of issue.path.slice(0, -1)) parent = parent && parent[key];
                const last = issue.path[issue.path.length - 1];
                if (limit === undefined || !parent || typeof parent[last] !== 'number') continue;
                parent[last] = Number(limit);
                changed = true;
            }
            if (!changed) return false;
        }
        return false;
    }

    // SECURITY: the gameserver runs this on a save that fails check(). A save
    // refused whole would leave the player's stored data as it was at login --
    // give items away, get a save refused, log back in and still have them. So
    // numbers go to their limits, and a list entry that still doesn't fit is
    // left out, so everything else is saved. `data` is message[2] of
    // WU_SAVE_PLAYER_DATA as plain JSON, changed in place.
    function repairPlayerSave(data) {
        const keepValid = (list, schema, max) =>
            (Array.isArray(list) ? list : []).filter((v) => clampTo(schema, v)).slice(0, max);
        const keepEntries = (obj, schema, max) =>
            Object.fromEntries(
                Object.entries(obj || {}).filter(([, v]) => clampTo(schema, v)).slice(0, max)
            );
        clampTo(saveUserInfoSchema, data[0]);
        const info = data[1];
        info.shortcuts = keepEntries(info.shortcuts, shortcutSchema, L.shortcutIndexMax);
        info.completeQuests = keepEntries(info.completeQuests, completeQuestSchema, L.completeQuestsMax);
        if (info.daily && !clampTo(dailySchema, info.daily)) delete info.daily;
        if (!tutorialTipsSchema.optional().safeParse(info.tutorialTips).success) delete info.tutorialTips;
        clampTo(playerInfoSchema, info);
        data[2] = keepValid(data[2], questSchema, L.questsOpenMax);
        data[3] = keepValid(data[3], achievementSchema, L.achievementIndexMax);
        for (const type of [0, 1, 2])
            data[4 + type] = keepValid(data[4 + type], itemObject(itemSlots(type)), itemSlots(type));
    }

    // The same for a list the whole world shares: refused whole because of one bad
    // entry, nothing that happened since the last good save would be kept. `list`
    // is plain JSON, changed in place: the auctions, bans, guilds (parsed) or look
    // prices of the WU_SAVE_* message `type`. Returns { list, dropped }: what can
    // be saved, and the entries that can't.
    function repairWorldList(type, list) {
        const validName = (n) =>
            stringField(L.playerNameLenMin, L.playerNameLenMax).safeParse(n).success;
        const fits = {
            [UM.WU_SAVE_PLAYER_AUCTIONS]: (v) => clampTo(auctionSchema, v),
            [UM.WU_SAVE_USER_BANS]: (v) => clampTo(banSchema, v),
            // A bad member doesn't cost the others their guild.
            [UM.WU_SAVE_GUILDS]: (v) => {
                if (!Array.isArray(v) || !Array.isArray(v[3])) return false;
                v[3] = v[3].filter(validName).slice(0, L.guildMembersMax);
                if (!validName(v[2])) v[2] = v[3][0];
                return guildsSchema.safeParse([v]).success;
            }
        }[type];
        // Prices go by their place in the list, so none can be left out.
        if (!fits) {
            clampTo(WU[type], [list]);
            return { list, dropped: [] };
        }
        const max = {
            [UM.WU_SAVE_PLAYER_AUCTIONS]: L.auctionEntriesMax,
            [UM.WU_SAVE_USER_BANS]: L.userBansTotal
        }[type];
        const kept = [];
        const dropped = [];
        for (const entry of list)
            (fits(entry) && !(kept.length >= max) ? kept : dropped).push(entry);
        return { list: kept, dropped };
    }

    // Logs (console.error) an outgoing message that doesn't match the
    // protocol. Returns true when it matches. Called on every send; the
    // message is still sent either way -- the receiver rejects it and logs
    // it too, but this line names the side that has to change.
    function checkOutgoing(message, from) {
        let res = check(message);
        // The receiver gets the message after JSON encoding, which turns
        // undefined into null, so it may pass there. Check that form too (only
        // when the direct check fails) before warning.
        if (!res.ok) {
            try {
                res = check(JSON.parse(JSON.stringify(message)));
            } catch (e) {
                // not JSON-encodable: keep the first result
            }
        }
        if (!res.ok)
            console.error(
                (from || 'protocol') +
                    ': outgoing ' +
                    res.name +
                    ' does not match shared/server/protocol/worlduser.js -- ' +
                    res.reason
            );
        return res.ok;
    }

    const isWorldToUser = (type) => Object.prototype.hasOwnProperty.call(WU, type);
    const isUserToWorld = (type) => Object.prototype.hasOwnProperty.call(UW, type);

    return {
        check,
        checkOutgoing,
        repairPlayerSave,
        repairWorldList,
        isWorldToUser,
        isUserToWorld,
        LIMITS,
        fields: {
            numberField,
            optionalNumberField,
            stringField,
            optionalStringField,
            arrayField,
            tupleField,
            recordField,
            namedObject,
            describeZodError
        }
    };
}
