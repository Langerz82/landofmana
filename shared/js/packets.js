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

// What is in each message the game server sends to a client, in the order it
// travels. The server makes them with pack(). The web client reads each with
// unpack() before it goes to its handler, and the Godot client with its own port
// (godot-client/scripts/net/packets.gd) and a copy of this list,
// packet_fields.gd. After changing the list:
//     cd client; UPDATE=1 node --test test/app/sharedrules.test.js
//
// A field is a number, or
//     name$     text
//     name*     anything else: a list, or whatever the reader makes of it
//     name?     may be missing, at the end only: null
//     ...name   all that is left, as a list (...name$ of texts, ...name* of anything)
//     name#     a number that says which of several messages this is: with 2, the
//               fields are those of '<message>:2', or of '<message>' if there is
//               no such line
//
// A new field goes at the end, or older clients read the wrong ones: their
// players have them until they update.
//
// Not here, as each is made in one place and has its own reader, which gets it as
// it came: WC_PLAYER
// (gameserver net/playerpacket.js), WC_QUEST and WC_ACHIEVEMENT (toClient()),
// WC_CLIENTDATA (net/clientdata.js), and the connection's own (WC_VERSION,
// BI_SYNCTIME). What the clients send is in gameserver/js/net/format.js.

import Types from './gametypes.js';

const E = Types.EntityTypes;
const SPAWN = 'id type# kind name$ map x y orientation';

export const PACKETS = {
    WC_ERROR: 'text$',

    // the player: exp by its name in stats.exp; `bars`: of each of Types.Bars the
    // amount and the maximum
    WC_PLAYERINFO: 'base attack defense sword bow hammer axe logging mining',
    WC_STAT: 'stat$ value change',
    WC_STATINFO: 'attack defense health luck free ...bars',
    WC_LEVELUP: 'type$ level exp',
    WC_ITEMLEVELUP: 'slot level exp',

    // maps and entities. `sprite`: another one than its kind's own.
    WC_TELEPORT_MAP: 'map status x y portal',
    WC_SPAWN: SPAWN,
    ['WC_SPAWN:' + E.PLAYER]: SPAWN + ' level hp hpMax aggressive sprite0 sprite1',
    ['WC_SPAWN:' + E.MOB]: SPAWN + ' level hp hpMax aggressive sprite$?',
    ['WC_SPAWN:' + E.ITEM]: SPAWN + ' count',
    ['WC_SPAWN:' + E.ITEMLOOT]: SPAWN + ' count',
    ['WC_SPAWN:' + E.NPCSTATIC]: SPAWN + ' npcQuestId sprite$?',
    ['WC_SPAWN:' + E.NPCMOVE]: SPAWN + ' npcQuestId sprite$?',
    ['WC_SPAWN:' + E.BLOCK]: SPAWN + ' sprite$?',
    ['WC_SPAWN:' + E.NODE]: SPAWN + ' level weaponType$ sprite$?',
    WC_DESPAWN: 'id map x y',
    WC_MOVE: 'time map id orientation state speed x y',
    WC_MOVEPATH: 'time map id orientation interrupted speed ...path*', // [x, y], ...
    WC_SET_SPRITE: 'id sprite0 sprite1',
    WC_BLOCK_MODIFY: 'id action block', // action: 0 picked up, 1 put down

    // combat and skills. isAttack: 1 a weapon's or a mob's attack, 0 damage over
    // time, a trap... (clients draw attacks).
    WC_DAMAGE: 'source target orientation change hp hpMax crit isAttack ...effects',
    WC_CHANGEPOINTS: 'id ...bars', // of each of Types.Bars: amount, maximum, change
    WC_SKILLLOAD: 'skill exp',
    WC_SKILL_XP: 'count ...skills', // skill, exp, ...
    WC_SKILL_CAST: 'source skill ...targets',
    WC_SKILLEFFECTS: 'id ...effects', // skill, milliseconds left, ...

    // items and shops
    WC_ITEMSLOT: 'store count ...items', // slot, -1 (now empty), or slot, kind, number, durability, durabilityMax, exp
    WC_GOLD: 'gold bankGold gems',
    WC_AUCTIONOPEN: 'tab count ...listings*', // index, seller, price, then the six of an item
    WC_APPEARANCE: 'looks$ ...prices', // looks: Utils.BinArrayToBase64()
    WC_HARVEST: 'id action x y duration?', // action: 1 starts, 2 ends

    // quests
    WC_SPEECH: 'id path* vars* delay?', // delay: when it isn't DIALOGUE_DELAY_DEFAULT
    WC_DAILY_TASKS: 'secondsLeft tasks*', // [kind, target, progress, xp, gold], ...
    WC_STORY: 'kind#',
    'WC_STORY:1': 'kind# mode chapter chapters chapterId$ done total npcQuestId npcKey$ npcName$ level exits* town',
    'WC_STORY:2': 'kind# chapter chapterId$ gold', // a chapter finished

    // other players
    WC_CHAT: 'id group$ text$ name$',
    WC_NOTIFY: 'group$ text$ ...vars*',
    WC_PARTY: 'kind#',
    'WC_PARTY:1': 'kind# ...members$',
    'WC_PARTY:2': 'kind# id name$', // an invite
    WC_GUILD: 'kind#',
    'WC_GUILD:1': 'kind# id name$ ...members*', // name, online, ...; the leader first; id 0: in none
    'WC_GUILD:2': 'kind# id name$ inviter$',
    'WC_GUILD:3': 'kind# sender$ text$', // chat
    WC_LEADERBOARD: 'categories*' // [category, [[name, value], ...], my rank, my value], ...
};

const parsed = new Map();

function parse(name) {
    let fields = parsed.get(name);
    if (!fields) {
        fields = PACKETS[name].split(' ').map((word) => {
            const [, rest, field, mark, optional] = /^(\.\.\.)?(\w+)([$*#]?)(\??)$/.exec(word);
            return { name: field, mark, rest: !!rest, optional: !!optional };
        });
        parsed.set(name, fields);
    }
    return fields;
}

// type -> name, of the messages in the list.
const names = new Map(Object.keys(PACKETS).filter((name) => !name.includes(':')).map((name) => [Types.Messages[name], name]));

// The fields of a message; kindOf(field, i) gives its value for a name# field.
function fieldsOf(name, kindOf) {
    const fields = parse(name);
    const i = fields.findIndex((field) => field.mark === '#');
    const one = i >= 0 && name + ':' + kindOf(fields[i], i);
    return one && PACKETS[one] ? parse(one) : fields;
}

const told = new Set();

// [type, { field: value, ... }], as a message's serialize() gives it, as the array
// that travels: [type, value, ...]. A message that isn't in the list has an array
// already: [type, [value, ...]].
export function pack([type, values]) {
    if (Array.isArray(values)) return [type, ...values];
    const name = names.get(type);
    const packet = [type];
    for (const field of fieldsOf(name, (kind) => values[kind.name])) {
        const value = values[field.name];
        if (field.rest) {
            packet.push(...value);
        } else if (value !== undefined) {
            packet.push(value);
        } else if (field.optional) {
            break;
        } else {
            // A mistake in the server: the rest still goes where it belongs.
            packet.push(null);
            const what = name + ' without ' + field.name;
            if (!told.has(what)) console.error('packets.js: ' + what);
            told.add(what);
        }
    }
    return packet;
}

const read = (mark, value) => (mark === '*' ? (value ?? null) : mark === '$' ? String(value ?? '') : Number(value ?? 0));

// The other way: what a client got after the message's type, by field. A message
// that isn't in the list stays the array it was.
export function unpack(type, data) {
    const name = names.get(type);
    if (!name) return data;
    const values = {};
    fieldsOf(name, (kind, i) => data[i]).forEach(({ name, mark, rest, optional }, i) => {
        if (rest) values[name] = data.slice(i).map((value) => read(mark, value));
        else values[name] = optional && (data[i] ?? null) === null ? null : read(mark, data[i]);
    });
    return values;
}
