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

// ============================================================================
// MIGRATION NOTE: this file used to implement its own small positional-array
// "DSL" for describing message shapes (tags like 'n'/'s'/'no'/'so'/'array'/
// 'object' packed into arrays like ['n',0,99]), plus a hand-rolled recursive
// checker (isTypeValid / _isTypeValid / checkFormat / checkFormatData) to
// walk it -- the same approach gameserver/js/format.js used to use, and this
// file is converted the same way and for the same reasons (see that file's
// migration note for the full rationale). The bugs that motivated this were:
//   - `_.isNumber(Number(msg))` is true for ANY input (Number("abc") is NaN,
//     and NaN's typeof is still 'number'), so every 'n'/'no' field accepted
//     objects, arrays, and garbage strings no matter what.
//   - A nested object-of-records (completeQuests: { "<questId>": {npcid} },
//     shortcuts: { "<index>": [n,n,n] }) needed the checker to recurse
//     correctly through 'object' -> per-value shape, which it never did
//     right -- this is the root of the reported "complete quests format
//     failed" bug. (A first Zod pass fixed that recursion but still
//     mis-modeled completeQuests' value as an [npcId,questId] tuple instead
//     of the real {npcid} object -- see the FIX note at that schema.)
//   - `ignoreLength: true` was used almost everywhere, so fields past what a
//     format described were never checked (the 19-field quest record case
//     below only ever validated 13 of its fields).
//   - Several `this.xxx` constants referenced in the old WU_SAVE_PLAYER_DATA
//     branch (this.playerNameMin/Max, this.usernameMin/Max) were never
//     assigned anywhere on the class, so those checks ran against
//     `undefined` bounds.
//
// This file now uses Zod (https://zod.dev) to describe every message shape,
// with the same field-builder helpers as gameserver/js/format.js
// (numberField, stringField, etc.) so the two files read the same way, plus
// a few userserver-specific helpers (recordField, namedObject) for the
// dynamic-key and named-field object shapes that only show up in
// player-save data. Game data is JSON end to end -- the shapes match what
// the userserver stores (database/redis/storageformat.js).
//
// REQUIRES: `npm install zod` in this project (userserver). I don't have
// access to package.json from here to install it myself -- please run that
// before deploying this.
// ============================================================================

import { z } from 'zod';
// FIX: this file uses `Types.UserMessages.*` throughout (the constructor
// below, plus the WU_SAVE_PLAYER_DATA/WU_SAVE_PLAYER_AUCTIONS/
// WU_SAVE_USER_BANS special cases in check()) but never imported `Types` --
// unlike gameserver/js/format.js, which does `import { Types } from
// './common.js'`. It only worked by accident: userserver/js/main.js's very
// first import is `./common.js`, which does `global.Types = Types` as a
// side effect, and since this module's own `const checker = new
// FormatChecker()` (bottom of this file) runs at import time, it happened
// to always execute after that global was already set, given main.js's
// current import order (common.js, then user.js/worldhandler.js, which
// import this file). Reorder those imports, or load this file from any
// entry point that doesn't happen to pull in common.js first (a test file,
// a script, a future refactor), and every `Types.UserMessages.X` reference
// throws `ReferenceError: Types is not defined` before the module finishes
// loading. Importing it directly here removes that hidden load-order
// dependency, matching the gameserver file's pattern.
import { Types, AppearanceData } from './common.js';

const itemKindMax = 2000;
const itemNumberMax = 100;
const itemDurabilityMax = 1000;
const itemExperienceMax = 9999999;
const itemPriceMax = 99999999;

const auctionEntriesMax = 9999;
// WU_SAVE_GUILDS: the whole world's guild list as one JSON string. Keep in
// step with gameserver/js/world/guildmanager.js's GUILDS_JSON_MAX (its guild
// and member caps keep a full list well under this).
const guildsJsonMax = 600000;

const achievementIndexMax = 99;
const achievementRankMax = 10;
// FIX: was 999999 (six nines) -- the odd one out among this file's other
// cumulative-progress caps (skillsXPMax/playerXpMax/playerSkillXpMax/
// playerGoldMax below are all 999999999, nine nines), which this value sits
// right next to and looks like a typo'd-short copy of. An achievement's
// "count" is the same kind of ever-growing cumulative counter (e.g. total
// kills/gathers toward that achievement) as XP or gold, not a small bounded
// stat like playerPVPStatsMax -- so a veteran/long-lived player's count can
// legitimately exceed six nines. Since checkFormat() failing here makes
// worldhandler.js's listener discard the WHOLE WU_SAVE_PLAYER_DATA packet
// (not just the achievements field -- see the "rejected malformed packet"
// path), a single achievement crossing 999999 was silently blocking that
// player's entire save (player info, quests, achievements, items, bank,
// equipment) on every autosave and logout, with no way to recover since the
// count only grows. Bumped to match the other cumulative counters.
const achievementCountMax = 999999999;

const skillsXPMax = 999999999;
// maps come from gameserver/maps/maplist.json (map2's sections alone add 13); kept in step with
// gameserver/js/format.js. Also bounds the map index of saved players and quest NPC ids.
// map index = map number x 100 + sub-index (gameserver map/mapmanager.js); quest ids hold it in 4 digits
const mapsCountMax = 10000;
const mapCoordsMax = 16384;
const orientationsMax = 4;

// NOTE: the original code declared `questCountMax` twice (999, then 99).
// var's redeclare-and-overwrite behavior meant 99 was the value actually in
// effect at runtime, so that's the value kept here (const disallows the
// duplicate declaration outright).
const questCountMax = 99;
const questIdMax = 999999999999999;
const questTypeMax = 9;
// FIX: was a flat 100 -- big enough for the old scheme (npcQuestId ===
// entity.kind, a small NPC-species id) but not the current one. gameserver's
// entity/npcstatic.js and entity/npcmove.js now set
// `npcQuestId = mapIndex * G_NPC_QUEST_ID_MAP_OFFSET + entity.id` (offset ==
// 1,000,000, see the G_NPC_QUEST_ID_MAP_OFFSET comment in gameserver's
// constants.js) so every NPC instance gets a globally-unique, ascending id
// instead of one shared by every NPC of the same kind. mapsCountMax (above)
// is this codebase's existing cap on how many maps can ever exist (only 3
// are defined today -- gameserver's mapmanager.js's maps[0..2] -- but the
// format layer has always allowed up to 10), so the highest npcQuestId any
// of those maps' NPCs could ever be assigned is just under
// mapsCountMax * 1,000,000. This file is a separate project from gameserver
// (no shared import), so the derivation is spelled out here rather than
// computed from an imported constant -- keep this in lockstep with
// gameserver/js/format.js's same-named constant (and with
// G_NPC_QUEST_ID_MAP_OFFSET itself) if either ever changes.
//
// This bound is what's actually enforced on the live save/load path: every
// completeQuests {npcid} entry and every persisted quest record's
// npcQuestId field (both below) is validated against it before
// saveQuests()/redis.js's hset ever writes it, and on every load.
const questNpcIdMax = mapsCountMax * 1000000 - 1;
const questStatusMax = 5;
const questStrDataLen = 32;

// Quest object "type" is an enum of reward/objective categories authored in
// shared/data/quests.json (e.g. quest 200600's object.type is 10). 9 was too
// low and rejected legitimate quest records -- bumped to 10 to match the
// actual max value present in that data.
const questObjectTypeMax = 10;
const questObjectKindMax = 999;
const questObjectCountMax = 999;
const questObjectChanceMax = 2000;
const questObjectLevelMax = 999;

const shortcutIndexMax = 8;
const shortcutTypeMax = 2;
const shortcutTypeIdMax = 999;

const usernameLenMin = 2;
const usernameLenMax = 16;
const userHashLenMin = 120;
const userHashLenMax = 120;
// Optional e-mail on CU_CREATE_USER. Only the length is checked here (so an
// old client that sends no e-mail, or a blank one, still passes); the actual
// address format is checked in user.js's handleCreateUser, which answers
// with an 'invalidemail' UC_ERROR instead of closing the connection.
// 254 = the longest address RFC 5321 allows.
const userEmailLenMax = 254;
// Optional invite code on CU_CREATE_USER / CU_UPGRADE_GUEST (invites.js). Room
// for a code typed with spaces or dashes; its real shape is checked there.
const inviteCodeLenMax = 20;

const playerNameLenMin = 2;
const playerNameLenMax = 16;
const playerColorsMaxLen = 6;
const playerSpritesMax = 999;
const playerPVPStatsMax = 999999;
const playerXpMax = 999999999;
const playerSkillXpMax = 999999999;
const playerStatPointsMax = 1000;
const playerStatFreePointsMax = 6000;
const playerGoldMax = 999999999;

// Gems cap -- matches database/databaselogic.js's gemsMax (see that file's
// own comment for why gems has no other format.js-level source to derive
// this from). Duplicated here rather than imported, same as this file's
// other small cross-cutting constants (e.g. playerGoldMax above). Used by
// message[1][0]'s gems field below -- was previously bounded at a flat
// 99999, which silently rejected (and so discarded the ENTIRE
// WU_SAVE_PLAYER_DATA save, not just this field) any player whose gems ever
// grew past that, well under the actual gemsMax this codebase enforces
// everywhere else.
const gemsMax = 999999999;

// FIX: message[1][0]'s "looks" field was bounded at a flat 45 characters --
// too small for some legitimate values.
//
// REFACTOR: recomputed for the new Utils.BinArrayToBase64()/Base64ToBinArray()
// codec (shared/js/utils.js). Each element of `user.looks` is a 0/1 flag, one
// per appearance item, so it's now packed 8 flags per byte
// (ceil(AppearanceData.Data.length / 8) bytes) and that byte string is real,
// unpadded base64-encoded (4 output characters per 3 input bytes, rounded
// up) -- unlike the old scheme this bound used to describe, which
// comma-joined 32-bit decimal chunks into a CSV string (up to 10 digits +
// a separator per 32 flags) despite Utils.BinArrayToBase64()'s name not
// actually being real base64 at the time. It genuinely is now, so this is
// both a tighter bound (roughly a third of the old worst case for the same
// AppearanceData.Data.length) and an accurate one. Still computed from
// AppearanceData.Data.length (imported from common.js above) rather than
// hardcoded, so this stays correct if the appearance data set ever grows or
// shrinks, the same way questNpcIdMax above is derived from mapsCountMax
// instead of being a bare number.
const playerLooksBytes = Math.ceil(AppearanceData.Data.length / 8);
const playerLooksMax = Math.ceil((playerLooksBytes * 4) / 3);

const worldNameLenMin = 2;
const worldNameLenMax = 16;
const worldUsersCountMin = 2;
const worldUsersCountMax = 1000;
const userServerPasswordLenMin = 10;
const userServerPasswordLenMax = 128;
const maxWorldCount = 10;
const maxPlayersPerUser = 20;
const worldKeyLenMin = 2;
const worldKeyLenMax = 16;

const serverAddressLenMin = 7;
const serverAddressLenMax = 99;
const serverPortMin = 1024;
const serverPortMax = 65535;
const serverProtocolLenMin = 2;
const serverProtocolLenMax = 5;

const playerLooksTotal = 177;
const playerLooksTotalCost = 10000;

const userBansTotal = 1000;
const banDateMin = 1730000000000;
const banDateMax = 3000000000000;

const getItemSlots = function (type) {
    if (type == 0) return 30;
    if (type == 1) return 96;
    if (type == 2) return 5;
    return 0;
};

// ----------------------------------------------------------------------------
// Field builders. Same names/semantics as gameserver/js/format.js so both
// files read the same way; the old DSL tag each one replaces is noted
// alongside every use below.
// ----------------------------------------------------------------------------

// 'n': a real number in [min,max]. z.number() rejects non-numbers (including
// NaN) outright -- unlike the old `_.isNumber(Number(msg))` check, which was
// always true no matter what was sent (see migration note above).
const numberField = (min, max) => z.number().min(min).max(max);

// 'no': same as 'n', but the value may legitimately be null (e.g. a quest's
// npcQuestId when the quest has no associated NPC).
const optionalNumberField = (min, max) =>
    z.union([z.null(), numberField(min, max)]);

// 's': a string with length in [min,max].
const stringField = (min, max) => z.string().min(min).max(max);

// 'so': same as 's', but may be null.
const optionalStringField = (min, max) =>
    z.union([z.null(), stringField(min, max)]);

// 'array' (homogeneous): every element of the array must match `element`,
// and the array itself must have between min and max items.
const arrayField = (element, min, max) => z.array(element).min(min).max(max);

// 'array' (fixed-shape tuple), e.g. a completeQuests pair [npcId, questId]
// or an item record [slot, kind, count, durability, durabilityMax,
// experience]. z.tuple() enforces the exact length itself.
const tupleField = (schemas) => z.tuple(schemas);

// Turns a failed safeParse()'s ZodError into a readable "which field, and
// why" string, e.g. "0.npcid: Number must be less than or equal to 100" for
// a bad completeQuests entry. `issue.path` is the exact location within the
// value (array indices / object keys) that failed -- without this, a format
// failure just logs a bare `false` and you're left guessing which field of
// the message was actually bad.
const describeZodError = (error) =>
    error.issues
        .map(
            (issue) =>
                `${issue.path.length ? issue.path.join('.') : '(root)'}: ${issue.message}`
        )
        .join('; ');

// 'object' with dynamic keys all mapping to the same shaped value (e.g.
// shortcuts keyed by slot index, or completeQuests keyed by quest slot).
// This is the shape the old DSL's 'object' handling never correctly
// validated -- that's the root of the reported "complete quests format
// failed" bug. z.record() + a key-count refinement replaces it directly.
const recordField = (valueSchema, maxKeys) =>
    z.record(z.string(), valueSchema).refine(
        (obj) => Object.keys(obj).length <= maxKeys,
        (obj) => ({
            message: `too many keys: ${Object.keys(obj).length} > ${maxKeys}`
        })
    );

// An object with exactly these named fields, each with its own schema
// (e.g. stats { attack, defense, ... }). Unknown keys are rejected.
const namedObject = (names, schemaFor) =>
    z.strictObject(Object.fromEntries(names.map((name, i) => [name, schemaFor(name, i)])));

// One inventory/bank/equipment item.
const itemObject = (slots) =>
    z.strictObject({
        slot: numberField(0, slots),
        kind: numberField(0, itemKindMax),
        count: numberField(0, itemNumberMax), // stack number / magic number
        durability: numberField(0, itemDurabilityMax),
        durabilityMax: numberField(0, itemDurabilityMax),
        experience: numberField(0, itemExperienceMax)
    });

// One quest, with up to two quest objects.
const questObjectSchema = z.strictObject({
    type: numberField(0, questObjectTypeMax),
    kind: numberField(0, questObjectKindMax),
    count: numberField(0, questObjectCountMax),
    chance: numberField(0, questObjectChanceMax),
    minLevel: numberField(0, questObjectLevelMax),
    maxLevel: numberField(0, questObjectLevelMax)
});
const questSchema = z.strictObject({
    id: numberField(0, questIdMax),
    type: numberField(0, questTypeMax),
    npcQuestId: numberField(0, questNpcIdMax),
    count: numberField(0, questCountMax),
    status: numberField(0, questStatusMax),
    data1: numberField(0, playerXpMax),
    data2: numberField(0, playerXpMax),
    object: questObjectSchema.optional(),
    object2: questObjectSchema.optional()
});

// The player record in WU_SAVE_PLAYER_DATA (message[1][1]).
const playerInfoSchema = z.strictObject({
    name: stringField(playerNameLenMin, playerNameLenMax),
    map: z.strictObject({
        mapIndex: numberField(0, mapsCountMax),
        x: numberField(0, mapCoordsMax),
        y: numberField(0, mapCoordsMax),
        orientation: numberField(0, orientationsMax)
    }),
    stats: namedObject(
        ['attack', 'defense', 'health', 'energy', 'luck', 'free'],
        (name) => numberField(0, name === 'free' ? playerStatFreePointsMax : playerStatPointsMax)
    ),
    exps: namedObject(
        ['base', 'attack', 'defense', 'move', 'sword', 'bow', 'hammer', 'axe', 'logging', 'mining'],
        () => numberField(0, playerXpMax)
    ),
    gold: numberField(0, playerGoldMax),
    skills: arrayField(numberField(0, playerSkillXpMax), 0, 100),
    pStats: namedObject(['pvpKills', 'pvpDeaths'], () => numberField(0, playerPVPStatsMax)),
    sprites: namedObject(
        ['armor', 'weapon', 'archerArmor', 'archerWeapon'],
        () => numberField(0, playerSpritesMax)
    ),
    // colors[0] has always been allowed as short text as well as a number.
    colors: tupleField([
        z.union([
            stringField(0, playerColorsMaxLen),
            z.number().refine((n) => String(n).length <= playerColorsMaxLen, 'too long')
        ]),
        numberField(0, playerColorsMaxLen)
    ]),
    shortcuts: recordField(
        tupleField([
            numberField(0, shortcutIndexMax),
            numberField(0, shortcutTypeMax),
            numberField(0, shortcutTypeIdMax)
        ]),
        shortcutIndexMax
    ),
    completeQuests: recordField(
        z.object({
            npcid: numberField(0, questNpcIdMax).nullable().optional()
        }),
        questCountMax
    )
});

const achievementsSchema = arrayField(
    z.strictObject({
        index: numberField(0, achievementIndexMax),
        rank: numberField(0, achievementRankMax),
        count: numberField(0, achievementCountMax)
    }),
    0,
    achievementIndexMax
);

const auctionSchema = z.strictObject({
    seller: stringField(0, playerNameLenMax),
    price: numberField(0, itemPriceMax),
    item: z.strictObject({
        kind: numberField(0, itemKindMax),
        count: numberField(0, itemNumberMax),
        durability: numberField(0, itemDurabilityMax),
        durabilityMax: numberField(0, itemDurabilityMax),
        experience: numberField(0, itemExperienceMax)
    })
});

class FormatChecker {
    constructor() {
        this.formats = {};

        this.formats[Types.UserMessages.CU_CREATE_USER] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(userHashLenMin, userHashLenMax),
            // Optional e-mail (missing, or '' when the player left it blank).
            stringField(0, userEmailLenMax).optional(),
            // Optional invite code ('' = none).
            stringField(0, inviteCodeLenMax).optional()
        ]);
        // [new password hash] -- same AES-wrapped form as CU_LOGIN_USER's.
        // Only accepted once logged in (user.js handleChangePassword).
        this.formats[Types.UserMessages.CU_CHANGE_PASSWORD] = tupleField([
            stringField(userHashLenMin, userHashLenMax)
        ]);
        // [username, email] -- the e-mail's format is checked in user.js
        // handleForgotPassword ('invalidemail'), only its length here.
        this.formats[Types.UserMessages.CU_FORGOT_PASSWORD] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(0, userEmailLenMax)
        ]);
        // [email] -- '' clears it; the format is checked in user.js handleUpdateEmail.
        this.formats[Types.UserMessages.CU_UPDATE_EMAIL] = tupleField([
            stringField(0, userEmailLenMax)
        ]);
        // [guest username, hash] -- the name's "guest" + 8 characters shape is
        // checked in user.js handleCreateGuest.
        this.formats[Types.UserMessages.CU_CREATE_GUEST] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(userHashLenMin, userHashLenMax)
        ]);
        // [new username, new password hash, e-mail ('' = none)] -- same fields as
        // CU_CREATE_USER. Only accepted once logged in (user.js handleUpgradeGuest).
        this.formats[Types.UserMessages.CU_UPGRADE_GUEST] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(userHashLenMin, userHashLenMax),
            stringField(0, userEmailLenMax).optional(),
            // Optional invite code ('' = none) -- the code the guest arrived with.
            stringField(0, inviteCodeLenMax).optional()
        ]);
        // [username, remember-me token] -- 64 hex chars (user.js handleLoginToken).
        this.formats[Types.UserMessages.CU_LOGIN_TOKEN] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(64, 64)
        ]);
        this.formats[Types.UserMessages.CU_MAKE_LOGIN_TOKEN] = tupleField([]);
        // [friend's e-mail] ('' = just make an invite link). Only accepted once
        // logged in (user.js handleSendInvite), which checks the e-mail's format.
        this.formats[Types.UserMessages.CU_SEND_INVITE] = tupleField([
            stringField(0, userEmailLenMax)
        ]);
        // [username, hash, legacyHashes?] -- legacyHashes: the same password
        // hashed with the account's old name(s), sent only after the server
        // answered 'legacyname' (an account renamed by the name cleanup, see
        // user.js checkUser).
        this.formats[Types.UserMessages.CU_LOGIN_USER] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(userHashLenMin, userHashLenMax),
            arrayField(stringField(userHashLenMin, userHashLenMax), 1, 2).optional()
        ]);
        this.formats[Types.UserMessages.CU_LOGIN_PLAYER] = tupleField([
            numberField(0, maxWorldCount),
            numberField(0, maxPlayersPerUser)
        ]);
        this.formats[Types.UserMessages.CU_CREATE_PLAYER] = tupleField([
            numberField(0, maxWorldCount),
            stringField(playerNameLenMin, playerNameLenMax)
        ]);
        // FIX (pre-existing, kept): CU_REMOVE_USER had no entry here at all.
        // check()'s final `else` branch rejects and closes the connection for
        // any message type not present in `this.formats`, and user.js's
        // listener runs check() on every inbound message before dispatch -- so
        // every CU_REMOVE_USER packet failed validation and account deletion
        // never worked. Client sends [CU_REMOVE_USER, username, hash] (see
        // client/js/userclient.js sendRemoveUser), same shape as CU_LOGIN_USER.
        this.formats[Types.UserMessages.CU_REMOVE_USER] = tupleField([
            stringField(usernameLenMin, usernameLenMax),
            stringField(userHashLenMin, userHashLenMax)
        ]);

        this.formats[Types.UserMessages.WU_GAMESERVER_INFO] = tupleField([
            stringField(worldNameLenMin, worldNameLenMax),
            numberField(0, worldUsersCountMax),
            numberField(worldUsersCountMin, worldUsersCountMax),
            // FIX: this was `['s',serverAddressLenMin,serverAddressLenMin]` --
            // both bounds were the min, so any address longer than
            // serverAddressLenMin (7) chars (e.g. "192.168.1.100") would fail the
            // *intended* range check. That range check was dead code in the old
            // DSL (see migration note), so this typo never fired in practice --
            // but now that real range checks run, it needs to be the max,
            // matching WU_PLAYER_LOADED's identical field below.
            stringField(serverAddressLenMin, serverAddressLenMax),
            numberField(serverPortMin, serverPortMax),
            stringField(userServerPasswordLenMin, userServerPasswordLenMax),
            stringField(worldKeyLenMin, worldKeyLenMax)
        ]);
        this.formats[Types.UserMessages.WU_UPDATE_PLAYER_COUNT] = tupleField([
            numberField(0, worldUsersCountMax),
            numberField(1, worldUsersCountMax)
        ]);

        this.formats[Types.UserMessages.WU_PLAYER_LOGGED_IN] = tupleField([
            numberField(0, 1),
            stringField(usernameLenMin, usernameLenMax),
            stringField(playerNameLenMin, playerNameLenMax)
        ]);
        this.formats[Types.UserMessages.WU_SAVE_PLAYERS_LIST] = tupleField([
            arrayField(
                stringField(playerNameLenMin, playerNameLenMax),
                0,
                worldUsersCountMax
            )
        ]);
        // FIX: added the leading playerName field to match the gameserver now
        // sending it (gameserver/js/user/userhandler.js's handleLoadPlayerData)
        // so worldhandler.js's handlePlayerLoaded can correlate this response
        // to the right pending login instead of guessing via shared state.
        this.formats[Types.UserMessages.WU_PLAYER_LOADED] = tupleField([
            stringField(playerNameLenMin, playerNameLenMax),
            stringField(serverProtocolLenMin, serverProtocolLenMax),
            stringField(serverAddressLenMin, serverAddressLenMax),
            numberField(serverPortMin, serverPortMax)
        ]);
        // [prices]: the appearance prices, by appearance index.
        this.formats[Types.UserMessages.WU_SAVE_PLAYER_LOOKS] = tupleField([
            arrayField(numberField(0, playerLooksTotalCost), 0, playerLooksTotal)
        ]);
        // WU_SAVE_USER_BANS is checked in check() below.
        this.formats[Types.UserMessages.WU_ADD_PLAYER_GOLD] = tupleField([
            stringField(playerNameLenMin, playerNameLenMax),
            numberField(0, playerGoldMax)
        ]);
    }

    // A list of inventory (type 0), bank (1) or equipment (2) items.
    checkPlayerItems(items, type) {
        const slots = getItemSlots(type);
        const res = arrayField(itemObject(slots), 0, slots).safeParse(items);
        if (!res.success) {
            console.info('fnItems: item list not correct format.');
            console.info(describeZodError(res.error));
            console.info(JSON.stringify(items));
            return false;
        }
        return true;
    }

    check(msg) {
        const message = msg.slice(0);
        const type = message.shift();

        if (type === Types.UserMessages.WU_SAVE_PLAYER_DATA) {
            console.info('WU_SAVE_PLAYER_DATA');

            let res, data, obj, arr;

            // message[0]: optional player name.
            // FIX: this used to read `this.playerNameMin`/`this.playerNameMax`,
            // which are never set anywhere on the class (always undefined). The
            // old range check was dead code anyway (see migration note) so this
            // never bit in practice, but the real constants are
            // playerNameLenMin/playerNameLenMax -- same ones CU_CREATE_PLAYER
            // uses above.
            if (message[0]) {
                res = stringField(playerNameLenMin, playerNameLenMax).safeParse(
                    message[0]
                );
                if (!res.success) {
                    console.info(
                        'message 0 (player name) failed: ' +
                            describeZodError(res.error)
                    );
                    return false;
                }
            }

            if (!Array.isArray(message[1])) {
                console.info('message 1 not an array.');
                return false;
            }
            if (message[1].length !== 7) {
                console.info('message 1 not length 7.');
                return false;
            }

            // message[1][0]: optional [username, sessionHash, gems, looks,
            // bankGold] record -- gameserver's loadPlayerDataUserInfo()
            // (gameserver/js/user/worldhandler.js).
            // FIX: same `this.usernameMin`/`this.usernameMax` undefined-constant
            // issue as above -- use the real usernameLenMin/usernameLenMax.
            //
            // REFACTOR: added the 5th element, bankGold -- gameserver's
            // worldhandler.js now sends player.items.gold[1] (the account's
            // shared gold) here too, alongside gems/looks, so userserver's
            // DBH.savePlayerUserInfo() has a value to write straight through
            // to "bank_gold" on every save (see that method's FIX comment,
            // redis.js) the same as savePlayerInfo() already does from
            // message[1][1]'s own copy of this value (msg[5] below) -- z.tuple()
            // is strict about length, so this schema has to grow to 5 fields or
            // every save would now fail validation outright the moment
            // gameserver started sending the extra element. Same
            // `numberField(0, playerGoldMax)` bound already used for msg[4]/
            // msg[5] below, since it's the same value.
            //
            // FIX: the "gems"/"looks" fields here (formerly unlabeled "n"/"s")
            // were bounded at numberField(0, 99999) and stringField(0, 45) --
            // both too small for real values, and since this whole tuple check
            // fails the ENTIRE WU_SAVE_PLAYER_DATA save (not just this one
            // record) the moment either bound is crossed, this was silently
            // dropping saves for any player whose gems exceeded 99999, or
            // whose base64-encoded "looks" string (see playerLooksMax's
            // comment above for the exact bit-packed-then-base64 format
            // Utils.BinArrayToBase64() now produces) ran past 45 characters.
            // Bounded against gemsMax/playerLooksMax instead, matching the
            // real caps this codebase enforces elsewhere for the same
            // values.
            msg = message[1][0];
            if (msg) {
                const fmt = tupleField([
                    stringField(usernameLenMin, usernameLenMax),
                    optionalStringField(120, 120),
                    numberField(0, gemsMax),
                    stringField(0, playerLooksMax),
                    numberField(0, playerGoldMax)
                ]);
                res = fmt.safeParse(msg);
                if (!res.success) {
                    console.info(
                        'message arr1-0 (username/hash record) failed: ' +
                            describeZodError(res.error)
                    );
                    return false;
                }
            }

            // [1]: the player record, [2]: quests, [3]: achievements,
            // [4]/[5]/[6]: inventory/bank/equipment -- all JSON objects and
            // arrays (gameserver user/worldhandler.js savePlayer()).
            res = playerInfoSchema.safeParse(message[1][1]);
            if (!res.success) {
                console.info('player data failed: ' + describeZodError(res.error));
                return false;
            }

            res = arrayField(questSchema, 0, questCountMax).safeParse(message[1][2]);
            if (!res.success) {
                console.info('quests format failed: ' + describeZodError(res.error));
                return false;
            }

            res = achievementsSchema.safeParse(message[1][3]);
            if (!res.success) {
                console.info('achievements format failed: ' + describeZodError(res.error));
                return false;
            }

            const stores = ['inventory', 'bank', 'equipment'];
            for (let type = 0; type < 3; type++) {
                if (!this.checkPlayerItems(message[1][4 + type], type)) {
                    console.info(stores[type] + ' data msg1-' + (4 + type) + ' format failed.');
                    return false;
                }
            }

            data = parseInt(message[2]);
            if (!(data === 0 || data === 1)) {
                console.info('update not 0 or 1.');
                return false;
            }

            return true;
        }

        if (type === Types.UserMessages.WU_SAVE_PLAYER_AUCTIONS) {
            console.info('WU_SAVE_PLAYER_AUCTIONS');
            // `message` is the world's whole auction list.
            if (!Array.isArray(message)) {
                console.error(
                    'WU_SAVE_PLAYER_AUCTIONS: message is not an array.'
                );
                return false;
            }
            if (message.length > auctionEntriesMax) {
                console.error('WU_SAVE_PLAYER_AUCTIONS: too many entries.');
                return false;
            }
            // Each entry: { seller, price, item: { kind, count, durability,
            // durabilityMax, experience } }.
            for (const rec of message) {
                const res = auctionSchema.safeParse(rec);
                if (!res.success) {
                    console.error(
                        `WU_SAVE_PLAYER_AUCTIONS format failed: ${describeZodError(res.error)}`
                    );
                    console.warn('record=' + JSON.stringify(rec));
                    return false;
                }
            }
            return true;
        }

        if (type === Types.UserMessages.WU_SAVE_USER_BANS) {
            console.info('WU_SAVE_USER_BANS');
            // message[0]: the bans to save.
            const arr = message[0];
            if (!Array.isArray(arr)) {
                console.error('WU_SAVE_USER_BANS: message[0] is not an array.');
                return false;
            }
            if (arr.length > userBansTotal) {
                console.error('WU_SAVE_USER_BANS: too many entries.');
                return false;
            }
            // Each entry: { username, banTime }.
            const banSchema = z.strictObject({
                username: stringField(usernameLenMin, usernameLenMax),
                banTime: numberField(banDateMin, banDateMax)
            });
            for (const rec of arr) {
                const res = banSchema.safeParse(rec);
                if (!res.success) {
                    console.error(
                        `WU_SAVE_USER_BANS format failed: ${describeZodError(res.error)}`
                    );
                    console.warn('record=' + JSON.stringify(rec));
                    return false;
                }
            }
            return true;
        }

        if (type === Types.UserMessages.WU_SAVE_GUILDS) {
            // [json]: an array of [id, name, leader, [members...]] guilds.
            const json = message[0];
            if (
                message.length !== 1 ||
                typeof json !== 'string' ||
                json.length > guildsJsonMax
            ) {
                console.error('WU_SAVE_GUILDS: not a JSON string within size.');
                return false;
            }
            let guilds;
            try {
                guilds = JSON.parse(json);
            } catch (err) {
                console.error('WU_SAVE_GUILDS: invalid JSON.');
                return false;
            }
            const guildShape = z.array(
                z.tuple([
                    z.number().int().min(1),
                    stringField(1, 32),
                    stringField(playerNameLenMin, playerNameLenMax),
                    z.array(stringField(playerNameLenMin, playerNameLenMax)).min(1).max(100)
                ])
            );
            const res = guildShape.safeParse(guilds);
            if (!res.success) {
                console.error(
                    `WU_SAVE_GUILDS format failed: ${describeZodError(res.error)}`
                );
                return false;
            }
            return true;
        }

        if (this.formats[type]) {
            const res = this.formats[type].safeParse(message);
            if (!res.success) {
                console.error(
                    `Message type ${type} format failed: ${describeZodError(res.error)}`
                );
                console.warn('message=' + JSON.stringify(message));
            }
            return res.success;
        }

        try {
            throw new Error();
        } catch (err) {
            console.info(err.stack);
        }
        console.error('Unknown message type: ' + type);
        console.warn('message=' + message);
        return false;
    }
}

const checker = new FormatChecker();

export default checker;
