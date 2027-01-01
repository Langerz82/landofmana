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

import { Types } from '../core/common.js';
import { z } from 'zod';
import Utils from '../../shared/server/serverutils.js';
import { itemSlots } from '../../shared/server/protocol/worlduser.js';
import protocol from './protocol.js';
import { ENTITY_ID_MAX } from '../../shared/server/ids.js';

// Limits shared with the userserver (shared/server/protocol/worlduser.js).
const { LIMITS } = protocol;

// Of a refused packet, which can be up to 32 KB.
const MAX_LOGGED_CHARS = 1000;
const {
    itemKindMax,
    itemNumberMax,
    mapCoordsMax,
    orientationsMax,
    questIdMax,
    questTypeMax,
    playerNameLenMin,
    playerNameLenMax,
    playerSpritesMax,
    playerGoldMax,
    playerLooksTotal
} = LIMITS;

const itemInventoryMax = itemSlots(0);
const itemBankMax = itemSlots(1);
const itemStoreTypeMax = 2;

const craftIdMax = 99;
const craftItemCount = 100;

export const auctionEntriesMax = LIMITS.auctionEntriesMax;
const auctionActionMax = 3;

// map indexes come from maps/maplist.json (map2's sections alone add 13 maps)
const mapIndexMax = 9999;
const entityIdMax = ENTITY_ID_MAX;
const mapPortalMax = 999;

const entityTypeNPCMin = 5;
const entityTypeNPCMax = 6;

const playerHashLenMax = 128;

const playerGemMax = 99999;
const playerStatMax = 5;
const playerSkillMax = 50;
const playerShortcutsMax = 5;
const playerShortcutsTypeMin = 0; // 0 empties the slot
const playerShortcutsTypeMax = 2;

const serverDateMin = 1730000000000;

const maxChatLength = 256;
// What a player types is refused, or cut to length, by its handler, with a word
// to the player: failing the check here would disconnect them for a typing
// mistake. So these limits only keep out what no client sends.
const maxTypedLength = 512; // chat (clients up to v151.1 add "// <name>: " to 256)
const typedNumberMax = Number.MAX_SAFE_INTEGER;

// Field builders. The letters are the tags used in the comments below.

// 'n': a real number in [min,max] (z.number() rejects non-numbers and NaN).
const numberField = (min, max) => z.number().min(min).max(max);

// A client-supplied timestamp field (BI_SYNCTIME's arg, and the leading
// "time" field of CW_ATTACK/CW_MOVE/CW_MOVEPATH).
const serverDateWindowMs = 24 * 60 * 60 * 1000; // 1 day
const serverDateField = () =>
    z
        .number()
        .min(serverDateMin)
        .refine(
            (val) => val <= Date.now() + serverDateWindowMs,
            {
                error: (issue) =>
                    `timestamp ${issue.input} too far in the future (now=${Date.now()})`
            }
        );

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

// 'array' (homogeneous): every element of the array must match `element`,
// and the array itself must have between min and max items.
const arrayField = (element, min, max) => z.array(element).min(min).max(max);

// 'array' (fixed-shape tuple), e.g. a CW_CONFIG entry ["screenWidth", 1920] or
// a CW_MOVEPATH waypoint [x,y]. z.tuple() enforces the exact length itself.
const tupleField = (schemas) => z.tuple(schemas);

// Turns a list of Zod issue objects into a readable "which field, and why"
// string, e.g. "arr[0][1]: Expected string, received number" for a CW_CONFIG
// entry whose value was in the wrong position. `issue.path` is the exact
// location within the message (array indices / object keys) that failed.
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

class FormatChecker {
    constructor() {
        this.formats = {};

        this.formats[Types.Messages.BI_SYNCTIME] = tupleField([
            serverDateField()
        ]);

        // LOGIN. Accounts, passwords and characters are the userserver's
        // business (userserver/js/net/format.js): the only login packet here is
        // the one that brings its key.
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
            intField(0, typedNumberMax), // price (shophandler.js has the limit)
            intField(0, itemStoreTypeMax).optional() // store type: 0 bag, 2 equipment
        ]);
        this.formats[Types.Messages.CW_CHAT] = tupleField([
            stringField(0, maxTypedLength)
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
            optionalStringField(0, maxTypedLength), // a player's name, as typed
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
        const itemSlotBaseSlot = [
            intField(0, 2), // action: 0 eat, 1 swap, 2 drop
            intField(0, 2), // slot type: 0 inventory, 1 bank, 2 equipment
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
        // Never mutate the caller's array -- packethandler.js/playerconnection.js
        // both still need the untouched `message` (including its leading type)
        // after this returns, so they can shift the type off themselves once
        // validation passes.
        const message = msg.slice(0);
        const type = message.shift();

        if (type === Types.Messages.CW_ITEMSLOT) {
            const res = this.itemSlotFormat.safeParse(message);
            if (!res.success) {
                // Zod v4 reports a failed union as one 'invalid_union' issue whose
                // `errors` holds one raw issue array per branch.
                const branchErrors = res.error.issues
                    .flatMap((issue) => issue.errors || [])
                    .map((issues) => describeIssues(issues))
                    .join(' | ');
                console.error(
                    `CW_ITEMSLOT format failed (${describeZodError(res.error)}${branchErrors ? `; branches: ${branchErrors}` : ''})`
                );
                console.warn('message=' + JSON.stringify(message).slice(0, MAX_LOGGED_CHARS));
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
                console.warn('message=' + JSON.stringify(message).slice(0, MAX_LOGGED_CHARS));
            }
            return res.success;
        }

        console.info(Utils.captureStack());
        console.error('Unknown message type: ' + type);
        console.warn('msg=' + JSON.stringify(msg).slice(0, MAX_LOGGED_CHARS));
        return false;
    }
}

const checker = new FormatChecker();

export const check = checker.check.bind(checker);

// Whether a client's message is as it should be. One that isn't closes their connection.
export function checkOrClose(connection, message) {
    if (check(message)) return true;
    connection.close('Invalid ' + Types.getMessageTypeAsString(parseInt(message[0])) + ' message format: ' + message);
    return false;
}
