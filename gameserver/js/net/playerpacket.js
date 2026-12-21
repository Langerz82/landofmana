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

// WC_PLAYER: everything a client needs about its own player at login, sent
// once as a comma-joined packet (Player.sendPlayerToClient). The clients
// read it by position, so the order of the sections and fields below is the
// wire format.

import { Types } from '../core/common.js';
import { G_DEBUG } from '../core/constants.js';
import QuestText from '../quests/questtext.js';

// Appends like Array#concat: an array's elements, or a single value.
function append(out, value) {
    if (Array.isArray(value)) {
        for (const v of value) out.push(v);
    } else {
        out.push(value);
    }
}

function header(p) {
    return [
        Types.Messages.WC_PLAYER,
        0,
        Date.now(),
        p.id,
        p.name,
        p.mapIndex,
        p.x,
        p.y,
        p.stats.hp,
        p.stats.ep,
        p.stats.exp.base,
        p.stats.exp.attack,
        p.stats.exp.defense,
        p.stats.exp.move,
        p.stats.exp.sword,
        p.stats.exp.bow,
        p.stats.exp.hammer,
        p.stats.exp.axe,
        p.stats.exp.logging,
        p.stats.exp.mining,
        p.colors[0],
        p.colors[1],
        p.items.gold[0],
        p.items.gold[1],
        p.user.gems,
        p.stats.attack,
        p.stats.defense,
        p.stats.health,
        p.stats.energy,
        p.stats.luck,
        p.stats.free
    ];
}

// Equipped items, then the armor and weapon sprites.
function equipment(out, p) {
    const items = p.items.equipment.rooms.filter(Boolean);
    out.push(items.length);
    for (const item of items) append(out, item.toArray());
    out.push(p.getSprite(0));
    out.push(p.getSprite(1));
}

// An inventory or bank: occupied count, then each item.
function storedItems(out, store) {
    out.push(store._occupiedCount);
    for (const item of store.rooms) {
        if (item) append(out, item.toArray());
    }
}

// Unfinished quests, 14 fields each: the 13 quest.toClient() fields, then the
// quest text references (QuestText.getQuestText(): lang paths incl. the
// summary -- a fresh client has none yet) as URI-encoded JSON, since the
// packet is comma-joined and encodeURIComponent escapes ','.
function quests(out, p) {
    const list = p.quests.quests.filter(function (q) {
        return q.status !== Types.QuestStatus.COMPLETE;
    });
    out.push(list.length);
    for (const q of list) {
        if (G_DEBUG) console.info(JSON.stringify(q));
        append(out, q.toClient());
        out.push(encodeURIComponent(JSON.stringify(QuestText.getQuestText(q, true))));
    }
}

function achievements(out, p) {
    out.push(p.achievements.length);
    for (const achievement of p.achievements) {
        append(out, achievement.toClient(achievement));
    }
}

function skills(out, p) {
    out.push(p.skills.length);
    for (const skill of p.skills) out.push(parseInt(skill.skillXP));
}

// The count is of every shortcut slot, but only set ones are sent (3 fields
// each) -- as the clients expect.
function shortcuts(out, p) {
    out.push(Object.keys(p.shortcuts).length);
    for (const id in p.shortcuts) {
        const sc = p.shortcuts[id];
        if (sc) {
            out.push(parseInt(sc[0]));
            out.push(parseInt(sc[1]));
            out.push(parseInt(sc[2]));
        }
    }
}

export function buildPlayerPacket(p) {
    const out = header(p);
    equipment(out, p);
    storedItems(out, p.items.inventory);
    storedItems(out, p.items.bank);
    quests(out, p);
    achievements(out, p);
    skills(out, p);
    shortcuts(out, p);
    return out;
}
