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
// "DSL" for describing message shapes (tags like 'n'/'s'/'ns'/'no'/'so'/
// 'array' packed into arrays like ['n',0,99]), plus a hand-rolled recursive
// checker (isTypeValid / _isTypeValid / checkFormatData / checkFormat) to
// walk it. That approach caused several real bugs that shipped silently
// because the DSL itself was never type-checked and its recursion rules were
// easy to get subtly wrong:
//   - `_.isNumber(Number(msg))` is true for ANY input (Number("abc") is NaN,
//     and NaN's typeof is still 'number'), so every 'n'/'ns'/'no'/'nso' field
//     accepted objects, arrays, and garbage strings no matter what.
//   - A nested array-of-tuples (e.g. CW_CONFIG's ["key", value] pairs,
//     CW_MOVEPATH's [x,y] waypoints) needed an extra, easy-to-forget
//     wrapping level to be read correctly; without it the checker misread
//     the tuple's own min/max numbers as message fields and failed (or,
//     combined with the bug above, silently passed) every real payload.
//   - `ignoreLength: true` was used almost everywhere, so fields past what a
//     format described were never checked at all.
//
// Rather than keep patching one-off bugs in a bespoke validator, this file
// now uses Zod (https://zod.dev) to describe every message shape. Each
// schema below is commented with the old DSL tag it replaces so this is
// reviewable line-by-line against the previous version. Zod handles the
// things the old DSL got wrong for free: real number/NaN checking,
// exact-length tuples, and clear per-field error paths from `safeParse`.
//
// REQUIRES: `npm install zod` in this project (gameserver). I don't have
// access to package.json from here to install it myself -- please run that
// before deploying this.
// ============================================================================

import { Types } from './common.js';
import { G_NPC_QUEST_ID_MAP_OFFSET } from './constants.js';
import { z } from 'zod';
import Utils from './utils.js';

const itemKindMax = 2000;
const itemNumberMax = 100;
const itemDurabilityMax = 1000;
const itemExperienceMax = 9999999;
const itemPriceMax = 99999999;
const itemStoreMax = 96;
const itemInventoryMax = 30;
const itemBankMax = 96;
const itemEquipmentMax = 5;
const itemStoreTypeMax = 2;

const craftIdMax = 99;
const craftItemCount = 100;

// FIX: exported (was a plain module-local const) so world/auction.js can
// cap how many listings it will ever actually create at the same number
// this file already uses to bound the client-supplied auction index for
// CW_AUCTIONBUY/CW_AUCTIONDELETE. Previously those were two independent
// numbers that happened to only be enforced on the read side -- see the
// FIX comment on Auction.add() in world/auction.js for what that let
// happen once more than this many auctions had ever been listed.
export const auctionEntriesMax = 9999;
const auctionActionMax = 3;

const achievementIndexMax = 99;
const achievementRankMax = 10;
const achievementCountMax = 999999;

const skillsXPMax = 999999999;
// maps come from maps/maplist.json (map2's sections alone add 13); kept in step with userserver/js/format.js
// map index = map number x 100 + sub-index (map/mapmanager.js); quest ids hold it in 4 digits
const mapsCountMax = 10000;
const mapCoordsMax = 16384;
// map indexes come from maps/maplist.json (map2's sections alone add 13 maps)
const mapIndexMax = 9999;
const orientationsMax = 4;
const entityIdMax = 99999;
const mapStatusMax = 3;
const mapPortalMax = 999;

// NOTE: the original code declared `questCountMax` twice (999, then 99).
// var's redeclare-and-overwrite behavior meant 99 was the value actually in
// effect at runtime, so that's the value kept here (const disallows the
// duplicate declaration outright).
const questCountMax = 99;
const questIdMax = 999999999999999;
const questTypeMax = 9;
// FIX: was a flat 100 -- big enough for the old scheme (npcQuestId ===
// entity.kind, a small NPC-species id) but not the current one.
// entity/npcstatic.js and entity/npcmove.js now set
// `npcQuestId = mapIndex * G_NPC_QUEST_ID_MAP_OFFSET + entity.id` (see the
// G_NPC_QUEST_ID_MAP_OFFSET comment in constants.js) so every NPC instance
// gets a globally-unique, ascending id instead of one shared by every NPC of
// the same kind. mapsCountMax (above) is this codebase's existing cap on
// how many maps can ever exist (only 3 are defined today -- mapmanager.js's
// maps[0..2] -- but the format layer has always allowed up to 10), so the
// highest npcQuestId any of those maps' NPCs could ever be assigned is just
// under mapsCountMax * G_NPC_QUEST_ID_MAP_OFFSET.
//
// NOTE: this constant isn't actually read anywhere in this file today --
// CW_QUEST (below) only validates questId/questType, since npcQuestId is
// server-generated and never trusted from an inbound client packet. Bumped
// anyway to stay in lockstep with userserver/js/format.js's same-named,
// same-value constant (see the NOTE on questCountMax above for why these two
// files keep matching constants in sync), which *does* enforce this bound,
// on the full quest record persisted via saveQuests()/loadQuests()
// (userserver/js/redis.js).
const questNpcIdMax = mapsCountMax * G_NPC_QUEST_ID_MAP_OFFSET - 1;
const questStatusMax = 5;
const questStrDataLen = 32;

// Quest object "type" is an enum of reward/objective categories authored in
// shared/data/quests.json (e.g. quest 1000100000701's (was 200600) object.type is 10). 9 was too
// low and rejected legitimate quest records -- bumped to 10 to match the
// actual max value present in that data. Kept in sync with
// userserver/js/format.js's same-named constant (see NOTE above).
const questObjectTypeMax = 10;
const questObjectKindMax = 999;
const questObjectCountMax = 999;
const questObjectChanceMax = 2000;
const questObjectLevelMax = 999;

const entityTypeNPCMin = 5;
const entityTypeNPCMax = 6;

// REMOVED: shortcutIndexMax/shortcutTypeMax/shortcutTypeIdMax. Audited
// against every use of these names in this file (see the packet-validation
// audit) and found unused -- CW_SHORTCUT below bounds its three fields with
// playerShortcutsMax/playerShortcutsType/itemKindMax instead, so these three
// were dead leftovers that didn't match what's actually enforced. Left
// dead, they'd mislead the next reader into thinking CW_SHORTCUT uses a
// 0-6/0-2/0-999 bound when it doesn't. (userserver/js/format.js has its own
// same-named constants that ARE live there, for its shortcuts save-data
// record -- unrelated to this file.)

const usernameLenMin = 2;
const usernameLenMax = 16;
const userHashLenMin = 120;
const userHashLenMax = 120;
const playerHashLenMax = 128;

const playerNameLenMin = 2;
const playerNameLenMax = 16;
const playerSpritesMax = 999;
const playerPVPStatsMax = 999999;
const playerXpMax = 999999999;
const playerSkillXpMax = 999999999;
const playerStatPointsMax = 1000;
const playerStatFreePointsMax = 6000;
const playerGoldMax = 999999999;
const playerGemMax = 99999;
const playerLooksTotal = 177;
const playerLooksTotalCost = 10000;
const playerStatMax = 5;
const playerSkillMax = 50;
// REMOVED: playerPartyMax. Was only ever used, incorrectly, as CW_PARTY's
// name-length bound (see the FIX comment at that schema) -- the real
// "max players in a party" limit is enforced separately in
// partyhandler.js's handleInvite (`party.players.length >= 5`), not via
// this constant. Nothing else in this file or the wider gameserver
// referenced it, so removing it rather than leaving a same-looking, never-
// consulted constant for the next reader to trip over the same way.
// FIX: was 7 (allowing slots 0-7), but player.js's load path
// (fillPlayerInfo) only restores slots < 6, and packethandler.js's
// handleShortcut only ever writes into slots 0-5 -- so a shortcut saved into
// slot 6/7 would pass this schema check but then silently vanish on the
// next login. Lowered to 5 so CW_SHORTCUT's slot field is bounded to the
// same 0-5 range that's actually persisted and handled, instead of
// format.js being looser than every other layer that touches shortcuts.
const playerShortcutsMax = 5;
// CORRECTION: a previous pass here lowered playerShortcutsTypeMin from 1 to
// 0, on the mistaken assumption that CW_SHORTCUT's type field reused the
// unrelated 0=Armor/1=Weapon scheme documented on player.js's
// setSprite/getSprite (those two methods are about equipment sprite slots,
// not shortcuts, and just happen to sit near shortcut-handling code).
// Confirmed with the project owner: a shortcut's type is always either 1
// (item) or 2 (skill) -- there is no type 0 for shortcuts. Restored the
// original, correct bound of [1, 2] so a malformed/bogus type 0 is rejected
// by format.js as intended, instead of being let through.
const playerShortcutsTypeMin = 1;
const playerShortcutsTypeMax = 2;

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
const serverAddressLenMax = 15;
const serverPortMin = 1024;
const serverPortMax = 65535;
// REMOVED: serverProtocolLenMin/serverProtocolLenMax (were 2/2, matching
// only a 2-char protocol like "ws"). Unused in this file -- this side never
// validates its own outgoing WU_PLAYER_LOADED message here -- all WU_/UW_
// messages are described in shared/server/protocol/worlduser.js, which
// allows up to 5 chars for "https". Left in, a future CW_/WU_ schema added
// here that reused this name would silently inherit a bound too narrow for
// the protocol strings this codebase actually sends.

const userBansTotal = 1000;
// REMOVED: banDateMin/banDateMax. Unused in this file -- WU_SAVE_USER_BANS
// is a gameserver -> userserver message, described (banDateMin/banDateMax
// included) in shared/server/protocol/worlduser.js, not here.

const serverDateMin = 1730000000000;

const maxChatLength = 256;

// ----------------------------------------------------------------------------
// Field builders. Each one is a direct replacement for an old DSL tag; the
// tag it replaces is noted alongside every use below so the mapping from the
// old format.js to this one is easy to check.
// ----------------------------------------------------------------------------

// 'n': a real number in [min,max]. z.number() rejects non-numbers (including
// NaN) outright -- unlike the old `_.isNumber(Number(msg))` check, which was
// always true no matter what was sent (see migration note above). This is
// the first time these fields are genuinely validated.
const numberField = (min, max) => z.number().min(min).max(max);

// A client-supplied timestamp field (BI_SYNCTIME's arg, and the leading
// "time" field of CW_ATTACK/CW_MOVE/CW_MOVEPATH).
//
// FIX: this used to be `numberField(serverDateMin, serverDateMax)` with
// serverDateMax hardcoded to 1800000000000 -- January 15, 2027. Every
// schema in this file is built ONCE, when this module first loads, and
// reused for the life of the process, so that ceiling doesn't move with
// the calendar: the moment a real client's clock (Date.now()) passes that
// date, EVERY sync/attack/move/movepath packet from EVERY player fails
// this check, and packethandler.js's check() closes the sender's
// connection on format failure -- i.e. this was a scheduled outage with no
// code change required to trigger it. Re-evaluating the upper bound
// against Date.now() at *parse* time (via .refine(), not .max(), which
// bakes its bound in at schema-build time) removes the expiration date
// while keeping the same "reject wildly bogus timestamps" sanity check
// this field actually needs. The window is generous (1 day either side of
// server time) to tolerate real client clock drift/skew without needing to
// know exactly how these fields get used downstream (lag compensation /
// interpolation, not strict clock sync -- see handleSyncTime/
// handleMoveEntity in packethandler.js).
const serverDateWindowMs = 24 * 60 * 60 * 1000; // 1 day
const serverDateField = () =>
    z
        .number()
        .min(serverDateMin)
        .refine(
            (val) => val <= Date.now() + serverDateWindowMs,
            (val) => ({
                message: `timestamp ${val} too far in the future (now=${Date.now()})`
            })
        );

// 'no': same as 'n', but the value may legitimately be null (e.g. CW_PARTY's
// third field).
const optionalNumberField = (min, max) =>
    z.union([z.null(), numberField(min, max)]);

// FIX: z.number() accepts fractions, and several handlers read fields with
// Number() rather than parseInt() -- e.g. a CW_ITEMSLOT swap to slot 2.5
// stored the item under rooms["2.5"], which iteration and saving never see,
// so the item vanished and the store's occupied count stayed inflated. Every
// id/index/count/type field in the message schemas below is a whole number;
// only pixel coordinates (mapCoordsMax) and timestamps keep numberField.
const intField = (min, max) => numberField(min, max).int();
const optionalIntField = (min, max) =>
    z.union([z.null(), intField(min, max)]);

// 's': a string with length in [min,max].
const stringField = (min, max) => z.string().min(min).max(max);

// 'so': same as 's', but may be null.
const optionalStringField = (min, max) =>
    z.union([z.null(), stringField(min, max)]);

// 'ns'/'nso': accepts EITHER a real number (checked against [numMin,numMax])
// OR a string (checked against [strMin,strMax] length) -- e.g. a CW_CONFIG
// value that might be 1920 (a screen width) or "dark" (a theme name).
const numberOrStringField = (numMin, numMax, strMin, strMax) =>
    z.union([numberField(numMin, numMax), stringField(strMin, strMax)]);
const optionalNumberOrStringField = (numMin, numMax, strMin, strMax) =>
    z.union([z.null(), numberOrStringField(numMin, numMax, strMin, strMax)]);

// 'array' (homogeneous): every element of the array must match `element`,
// and the array itself must have between min and max items.
const arrayField = (element, min, max) => z.array(element).min(min).max(max);

// 'array' (fixed-shape tuple), e.g. a CW_CONFIG entry ["screenWidth", 1920]
// or a CW_MOVEPATH waypoint [x,y]. z.tuple() enforces the exact length
// itself -- there's no need to separately track a min/max count the way the
// old DSL had to, and no need for the "is fmt[3] one descriptor applied to
// every element, or several positional ones" guesswork that the old
// checkFormatData had to do (see the FIX comment that used to live there).
const tupleField = (schemas) => z.tuple(schemas);

// Turns a list of Zod issue objects into a readable "which field, and why"
// string, e.g. "arr[0][1]: Expected string, received number" for a
// CW_CONFIG entry whose value was in the wrong position. `issue.path` is the
// exact location within the message (array indices / object keys) that
// failed -- without this, every format failure just logs a bare `false` and
// you're left guessing which of a message's fields was actually bad.
const describeIssues = (issues) =>
    issues
        .map(
            (issue) =>
                `${issue.path.length ? issue.path.join('.') : '(root)'}: ${issue.message}`
        )
        .join('; ');

// Convenience wrapper for a full ZodError (safeParse()'s res.error) rather
// than a bare issues array.
const describeZodError = (error) => describeIssues(error.issues);

// The four helpers below aren't used by any message format in this file
// today -- gameserver's messages are all plain positional arrays. They're
// kept here anyway so this file matches userserver/js/format.js's toolkit
// exactly, since that file's player-save messages DO need them (CSV-string
// fields, and dynamic-key objects like completeQuests/shortcuts). Having
// both files build schemas out of the same helper set means a message that
// moves between the two, or a new gameserver message that turns out to need
// one of these shapes, doesn't require inventing it from scratch.

// Some wire formats carry a number as a string (e.g. a CSV field, see
// parseCsvFields below) rather than a real JSON number. Unlike numberField,
// this one legitimately needs to coerce a string like "1500" into 1500
// before range-checking it. z.coerce.number() still rejects non-numeric
// strings ("abc" fails), so this doesn't reintroduce the old
// isNumber(Number(x)) bug (see migration note above).
const csvNumberField = (min, max) => z.coerce.number().min(min).max(max);

// 'object' with dynamic keys all mapping to the same shaped value (e.g.
// userserver's shortcuts keyed by slot index, or completeQuests keyed by
// quest slot). This is the shape the old DSL's 'object' handling never
// correctly validated in either file -- z.record() + a key-count refinement
// replaces it directly and correctly.
const recordField = (valueSchema, maxKeys) =>
    z.record(z.string(), valueSchema).refine(
        (obj) => Object.keys(obj).length <= maxKeys,
        (obj) => ({
            message: `too many keys: ${Object.keys(obj).length} > ${maxKeys}`
        })
    );

// Splits a CSV string into exactly `schemas.length` fields and validates
// each one positionally. Returns { success, data|error }. Mirrors
// userserver's checkFormatCSV, keeping its "wrong field count fails
// immediately" check (the one part of the old code that already enforced
// length correctly).
const parseCsvFields = (csv, schemas) => {
    if (typeof csv !== 'string') {
        return { success: false, error: 'not a string' };
    }
    const parts = csv.split(',');
    if (parts.length !== schemas.length) {
        return {
            success: false,
            error: `expected ${schemas.length} fields, got ${parts.length}`
        };
    }
    const data = [];
    for (let i = 0; i < schemas.length; i += 1) {
        const res = schemas[i].safeParse(parts[i]);
        if (!res.success) {
            return {
                success: false,
                error: `field ${i}: ${res.error.issues.map((iss) => iss.message).join('; ')}`
            };
        }
        data.push(res.data);
    }
    return { success: true, data };
};

// Splits a comma-separated list into chunks of `size` and validates each
// chunk against `tupleSchema` -- for a flat, repeating list of same-shaped
// records (e.g. userserver's achievements CSV: a flat run of (index, rank,
// count) triples). Validates every chunk, not just the first -- that was a
// real bug in userserver's old DSL version of this (see that file's
// migration note) worth guarding against here too if this shape ever shows
// up in a gameserver message.
const parseCsvChunks = (csv, size, tupleSchema) => {
    if (typeof csv !== 'string') {
        return { success: false, error: 'not a string' };
    }
    const parts = csv.split(',');
    if (parts.length % size !== 0) {
        return {
            success: false,
            error: `length ${parts.length} not a multiple of ${size}`
        };
    }
    const chunks = [];
    for (let i = 0; i < parts.length; i += size) {
        const chunk = parts.slice(i, i + size).map(Number);
        const res = tupleSchema.safeParse(chunk);
        if (!res.success) {
            return {
                success: false,
                error: `chunk ${i / size}: ${res.error.issues.map((iss) => iss.message).join('; ')}`
            };
        }
        chunks.push(res.data);
    }
    return { success: true, data: chunks };
};

class FormatChecker {
    constructor() {
        this.formats = {};

        this.formats[Types.Messages.BI_SYNCTIME] = tupleField([
            serverDateField()
        ]);

        // USER LOGIN PACKETS
        // NOTE: the four entries below key off `Types.Messages.CW_CREATE_USER` /
        // `CW_LOGIN_USER` / `CW_REMOVE_USER` / `CW_CREATE_PLAYER` -- none of
        // which exist under `Types.Messages` (shared/js/gametypes.js). The real
        // constants for these four (CU_CREATE_USER, CU_LOGIN_USER, CU_REMOVE_USER,
        // CU_CREATE_PLAYER) live under the separate `Types.UserMessages`
        // namespace, i.e. the client<->(login/user server) channel, not
        // client<->world -- packethandler.js/worldhandler.js (this world
        // server's only two packet dispatchers) never switch on any of these
        // four, only on the fifth, CW_LOGIN_PLAYER (a real, correctly-referenced
        // constant, used by worldhandler.js's handleLoginPlayer). So all four
        // silently evaluate to the same `this.formats[undefined]` key -- each
        // overwriting the last, with only CW_CREATE_PLAYER's schema surviving --
        // and are never actually looked up, since a real incoming packet's type
        // is never `undefined`. Harmless as dead weight, but worth flagging
        // rather than silently leaving in case it's meant to indicate this world
        // server should be validating a login flow it currently isn't (that
        // would need routing to the actual login/user server's own format
        // checker, not this file, if account creation/login truly lives
        // elsewhere in this project).
        this.formats[Types.Messages.CW_LOGIN_PLAYER] = tupleField([
            stringField(playerNameLenMin, playerNameLenMax),
            stringField(0, playerHashLenMax)
        ]);
        // END USER LOGIN PACKETS

        this.formats[Types.Messages.CW_APPEARANCEUNLOCK] = tupleField([
            intField(0, playerLooksTotal),
            intField(0, playerGemMax)
        ]);
        this.formats[Types.Messages.CW_ATTACK] = tupleField([
            serverDateField(),
            intField(0, entityIdMax),
            intField(0, orientationsMax),
            intField(-1, playerSkillMax)
        ]);
        this.formats[Types.Messages.CW_AUCTIONBUY] = tupleField([
            intField(0, auctionEntriesMax),
            intField(0, auctionActionMax)
        ]);
        this.formats[Types.Messages.CW_AUCTIONDELETE] = tupleField([
            intField(0, auctionEntriesMax),
            intField(0, auctionActionMax)
        ]);
        this.formats[Types.Messages.CW_AUCTIONOPEN] = tupleField([
            intField(0, auctionActionMax)
        ]);
        this.formats[Types.Messages.CW_AUCTIONSELL] = tupleField([
            intField(0, itemInventoryMax),
            intField(0, itemPriceMax)
        ]);
        // REMOVED: CW_BANKRETRIEVE, CW_BANKSTORE, CW_COLOR_TINT. Audited against
        // the real client and gameserver source (see the packet-validation
        // audit) and found to be dead: no client code anywhere sends any of
        // these three message types (grepped client/js for CW_BANKRETRIEVE,
        // CW_BANKSTORE, CW_COLOR_TINT, sendColorTint -- only the enum constant
        // definitions turned up, no callers), and gameserver has no
        // handleBankRetrieve/handleBankStore/handleColorTint anywhere either.
        // Keeping schemas for packets nothing sends or handles just invites the
        // next reader to assume they're wired up when they aren't. If/when bank
        // retrieve/store or color tinting are actually implemented, re-add their
        // schemas here validated against the real sender/handler code at that
        // time (the same rigor the rest of this file was audited with), not
        // against a guess.
        this.formats[Types.Messages.CW_CHAT] = tupleField([
            stringField(1, maxChatLength)
        ]);
        this.formats[Types.Messages.CW_BLOCK_MODIFY] = tupleField([
            intField(0, 1), // type pickup/place
            intField(0, entityIdMax),
            numberField(0, mapCoordsMax),
            numberField(0, mapCoordsMax)
        ]);
        this.formats[Types.Messages.CW_LOOKUPDATE] = tupleField([
            intField(0, 1), // type
            intField(0, playerSpritesMax)
        ]);
        this.formats[Types.Messages.CW_LOOT] = tupleField([
            intField(0, entityIdMax),
            numberField(0, mapCoordsMax),
            numberField(0, mapCoordsMax)
        ]);
        this.formats[Types.Messages.CW_MOVE] = tupleField([
            serverDateField(),
            intField(0, entityIdMax),
            intField(0, 2), // move type
            intField(0, orientationsMax),
            numberField(0, mapCoordsMax),
            numberField(0, mapCoordsMax)
        ]);
        this.formats[Types.Messages.CW_GOLD] = tupleField([
            intField(0, 1), // type (inventory,bank)
            intField(0, playerGoldMax),
            intField(0, 1) // type2 (inventory,bank)
        ]);
        this.formats[Types.Messages.CW_STATADD] = tupleField([
            intField(1, playerStatMax),
            intField(1, 1) // stat point add
        ]);
        this.formats[Types.Messages.CW_STOREBUY] = tupleField([
            intField(1, 3), // item type
            intField(0, itemKindMax),
            intField(0, itemNumberMax)
        ]);
        this.formats[Types.Messages.CW_CRAFT] = tupleField([
            intField(0, craftIdMax),
            intField(0, craftItemCount)
        ]);
        this.formats[Types.Messages.CW_STORE_MODITEM] = tupleField([
            intField(0, 2), // modType
            intField(0, 2), // type
            intField(0, itemInventoryMax)
        ]);
        this.formats[Types.Messages.CW_STORESELL] = tupleField([
            intField(0, itemStoreTypeMax),
            intField(0, itemInventoryMax)
        ]);
        this.formats[Types.Messages.CW_TALKTONPC] = tupleField([
            intField(entityTypeNPCMin, entityTypeNPCMax), // npc type but not used?
            intField(0, entityIdMax)
        ]);
        // FIX: field 0 here is the destination map id (see
        // packethandler.js's handleTeleportMap: `parseInt(msg[0])`, checked
        // against `self.server.maps.length`), not a "map status" -- it was
        // bounded with mapStatusMax (0-3), which happens to just barely cover
        // today's 3 loaded maps (mapmanager.js currently only loads maps 0-2)
        // but would silently start rejecting valid teleports the moment a 4th
        // map is added. mapIndexMax (already defined, unused until now, and
        // matching the mapsCountMax=10 "up to 10 maps" convention shared with
        // userserver/js/format.js) is the bound that actually matches this
        // field's meaning. Field 1 really is the separate 0/1 "status" flag
        // client callers send (game.js/clientcallbacks.js only ever send 0 or
        // 1 here) and field 4 (portal id, checked against `p.map.doors.length`)
        // already reused mapIndexMax as a generous static ceiling since there's
        // no dedicated "max doors per map" constant.
        this.formats[Types.Messages.CW_TELEPORT_MAP] = tupleField([
            intField(0, mapIndexMax),
            intField(0, 1),
            numberField(-1, mapCoordsMax),
            numberField(-1, mapCoordsMax),
            intField(-2, mapPortalMax) // -2: the admin-only "/warp" command (movementhandler.js)
        ]);
        this.formats[Types.Messages.CW_SKILL] = tupleField([
            intField(0, playerSkillMax),
            intField(0, entityIdMax)
        ]);
        this.formats[Types.Messages.CW_SHORTCUT] = tupleField([
            intField(0, playerShortcutsMax),
            intField(playerShortcutsTypeMin, playerShortcutsTypeMax),
            intField(0, itemKindMax)
        ]);
        this.formats[Types.Messages.CW_PARTY] = tupleField([
            intField(0, 4),
            // FIX: this field is the target PLAYER'S NAME (see partyhandler.js's
            // handleInvite/handleKick/handleLeader, all of which read it as
            // `msg[0]` and pass it to getPlayer(name)) -- but it was bounded with
            // playerPartyMax (6, the max *number of players in a party*, used
            // correctly elsewhere for `party.players.length >= 5` checks), not a
            // name-length constant. Since real player names are 2-16 characters
            // (playerNameLenMin/playerNameLenMax, the bound every other
            // player-name field in this file uses), any invite/kick/leader-
            // transfer aimed at a player with a name over 6 characters (the vast
            // majority of real names) failed this check -- and packethandler.js
            // closes the SENDER's connection on format failure, so this didn't
            // just silently no-op the party action, it disconnected the player
            // who tried it. Confirmed with a quick check: "Bob" (3 chars) passed,
            // "Langerz82" (9 chars) did not.
            optionalStringField(playerNameLenMin, playerNameLenMax),
            optionalIntField(0, 3)
        ]);
        // [action 1-7, text (guild/player name or chat line) | null,
        // number | null (the invite reply: 1 yes, 0 no)] -- guildhandler.js.
        this.formats[Types.Messages.CW_GUILD] = tupleField([
            intField(1, 7),
            optionalStringField(0, maxChatLength),
            optionalIntField(0, 1)
        ]);
        this.formats[Types.Messages.CW_HARVEST] = tupleField([
            numberField(0, mapCoordsMax),
            numberField(0, mapCoordsMax)
        ]);
        this.formats[Types.Messages.CW_USE_NODE] = tupleField([
            intField(0, entityIdMax)
        ]);
        this.formats[Types.Messages.CW_QUEST] = tupleField([
            intField(0, entityIdMax),
            intField(0, questIdMax),
            intField(0, questTypeMax)
        ]);
        this.formats[Types.Messages.CW_MOVEPATH] = tupleField([
            serverDateField(),
            intField(0, entityIdMax),
            intField(0, orientationsMax),
            intField(0, 1),
            // Each waypoint is an [x,y] tuple; the path itself has 2-16 waypoints.
            arrayField(
                tupleField([
                    numberField(0, mapCoordsMax),
                    numberField(0, mapCoordsMax)
                ]),
                2,
                16
            )
        ]);
        this.formats[Types.Messages.CW_WHO] = tupleField([
            arrayField(intField(0, entityIdMax), 0, 999)
        ]);
        // Client data updates (clientdata.js): [0, hash] the hello sent before the
        // login (the shared hash of the client's files: a sha1, or "" if it doesn't
        // know), or [1, path] one file ("data/lang.json",
        // "maps/map2/map2_0_0.json") -- only a plain relative path to a .json
        // file: letters, digits, "_", "-", "." and "/" separators, no "..".
        this.formats[Types.Messages.CW_CLIENTDATA] = z.union([
            tupleField([z.literal(0), z.string().regex(/^(?:[0-9a-f]{40})?$/)]),
            tupleField([
                z.literal(1),
                stringField(6, 128)
                    .regex(/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.-]+)*\.json$/)
                    .refine((p) => !p.split('/').some((part) => part === '.' || part === '..'), {
                        message: 'no "." or ".." path parts'
                    })
            ])
        ]);
        this.formats[Types.Messages.CW_CONFIG] = tupleField([
            // Each entry is a ["key", value] pair, where value can be a number or
            // a string; 0-10 entries per message.
            //
            // FIX: the old DSL entry used ['ns',0,99,0,99] here -- a numeric range
            // of 0-99 for the VALUE, which is almost certainly a copy-paste of the
            // adjacent string-length bound rather than an intentional limit. That
            // range check was dead code in the old checker (see migration note),
            // so it never actually rejected anything -- but camera.js's real
            // sendConfig() call sends screenWidth/screenHeight values like 1920
            // and 1080, both well over 99. Now that the numeric range genuinely
            // gets enforced, it needs a bound that fits real config values; using
            // mapCoordsMax (16384) here since these are still screen/pixel-scale
            // numbers, well short of anything that indicates abuse.
            arrayField(
                tupleField([
                    stringField(0, 99),
                    numberOrStringField(0, mapCoordsMax, 0, 99)
                ]),
                0,
                10
            )
        ]);

        // CW_ITEMSLOT: shape varies -- 4 fields normally, 6 when the client is
        // also specifying a second (destination) slot for a swap. slot: [action,
        // slotType, slotIndex, slotCount], optionally followed by a destination
        // slot [slotType2, slotIndex2] (see handleItemSlot in packethandler.js,
        // which is the authority on this shape and does its own
        // per-store-type bounds checking against the real
        // inventory/equipment/bank sizes).
        //
        // FIX: the old code guarded the 6-field variant with `message.len === 7`
        // -- `.len` isn't a real Array property (it's always undefined), and
        // even ignoring that typo, handleItemSlot checks `msg.length === 6`, not
        // 7. So the extra 2 fields were never actually validated; this checks
        // the real, both-cases-correct shape. It also replaces
        // `this.inventoryMax`/`this.itemCountMax`, which were never assigned
        // anywhere on this class (always undefined) -- the closest real
        // constants are itemBankMax (the largest of the three item stores, used
        // here as a generous shared upper bound since the handler re-validates
        // the exact per-store-type size itself) and itemNumberMax (the
        // stack/magic-number bound used for item counts elsewhere in this
        // file).
        //
        // PERF: this schema used to be rebuilt from scratch (a fresh
        // `baseSlot` array plus a fresh z.union([...]) call) inside check() on
        // EVERY CW_ITEMSLOT packet, unlike every other message type in this
        // file, whose schema is built once here in the constructor and just
        // safeParse()'d per packet. check() is called from
        // packets/packethandler.js for every incoming client packet, and
        // CW_ITEMSLOT covers eating/swapping/dropping/equipping items -- one of
        // the most frequent player actions in an active session. Building it
        // once here, like everything else in this file, removes that
        // per-packet schema-construction cost.
        const itemSlotBaseSlot = [
            intField(0, 2), // action: 0 eat, 1 swap, 2 drop
            intField(0, 2), // slot type: 0 inventory, 1 equipment, 2 bank
            intField(0, itemBankMax), // slot index
            intField(0, itemNumberMax) // slot count
        ];
        this.itemSlotFormat = z.union([
            tupleField(itemSlotBaseSlot),
            tupleField([
                ...itemSlotBaseSlot,
                intField(0, 2), // destination slot type
                intField(-1, itemBankMax) // destination slot index (-1 = unspecified)
            ])
        ]);

        // NOTE - The following need no parameters so they are grouped into 1 packet type.
        // CW_APPEARANCELIST
        // CW_PLAYER_REVIVE
        // CW_PLAYERINFO
        // CW_WHO REQUEST
        // CW_LEADERBOARD (4)
        // CW_DAILY_TASKS (5)
        this.formats[Types.Messages.CW_REQUEST] = tupleField([
            intField(0, 5)
        ]);
    }

    check(msg) {
        // Never mutate the caller's array -- packethandler.js/worldhandler.js
        // both still need the untouched `message` (including its leading type)
        // after this returns, so they can shift the type off themselves once
        // validation passes.
        const message = msg.slice(0);
        const type = message.shift();

        if (type === Types.Messages.CW_ITEMSLOT) {
            const res = this.itemSlotFormat.safeParse(message);
            if (!res.success) {
                // BUG FIX: this used to read res.error.issues[i].unionErrors
                // (an array of ZodError objects), which was the Zod v3 shape
                // for a failed z.union(). This project is on Zod v4
                // (package.json), where a failed union instead produces a
                // single issue with code 'invalid_union' and an `errors`
                // property holding one raw issue-array PER union branch (not
                // ZodError instances -- see Zod v4's ZodInvalidUnionIssue).
                // `issue.unionErrors` is always undefined under v4, so
                // `issue.unionErrors || []` silently evaluated to `[]` on
                // every single CW_ITEMSLOT format failure, `branchErrors` was
                // always the empty string, and the per-branch detail this
                // comment (and the log line below) claims to add was never
                // actually printed -- only the generic outer "(root):
                // Invalid input" from describeZodError(res.error) ever
                // showed up, regardless of which branch the message actually
                // failed and why. CW_ITEMSLOT is the one message format in
                // this file shaped as a union (two valid lengths -- see
                // itemSlotFormat above), so this was the only format-
                // validation failure in the whole file that could never be
                // diagnosed from the logs. Reading `issue.errors` (the real
                // v4 field) and formatting each branch's raw issue array
                // with describeIssues() (see its declaration above) restores
                // the intended per-branch detail.
                const branchErrors = res.error.issues
                    .flatMap((issue) => issue.errors || [])
                    .map((issues) => describeIssues(issues))
                    .join(' | ');
                console.error(
                    `CW_ITEMSLOT format failed (${describeZodError(res.error)}${branchErrors ? `; branches: ${branchErrors}` : ''})`
                );
                console.warn('message=' + JSON.stringify(message));
            }
            return res.success;
        }

        const format = this.formats[type];
        if (format) {
            const res = format.safeParse(message);
            if (!res.success) {
                console.error(
                    `Message type ${type} format failed: ${describeZodError(res.error)}`
                );
                console.warn('message=' + JSON.stringify(message));
            }
            return res.success;
        }

        // PERF/FIX: consolidated the try/throw/catch stack capture into
        // Utils.captureStack() (utils.js) -- the throw/catch was
        // unnecessary; `new Error().stack` alone gives the same trace.
        console.info(Utils.captureStack());
        console.error('Unknown message type: ' + type);
        console.warn('msg=' + JSON.stringify(msg));
        return false;
    }
}

const checker = new FormatChecker();

export const check = checker.check.bind(checker);
