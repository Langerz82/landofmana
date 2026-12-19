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

// Per-kind data for the entity types that have no data file of their own
// elsewhere: moving NPCs, blocks, traps and nodes. Each entry's `spriteName`
// is the sprite that kind is drawn with -- so the client looks sprites up
// instead of building their names from the kind. npcmoves/blocks/traps are
// arrays indexed by kind (like shared/data/npcs.json); nodes.json lists its
// kinds with a "kind" field (Coal, Campfire... chests are kind 99).
import fetchJson from '../lib/fetchjson.js';

const [npcMoves, blocks, nodes, traps] = await Promise.all([
    fetchJson('shared/data/npcmoves.json'),
    fetchJson('shared/data/blocks.json'),
    fetchJson('shared/data/nodes.json'),
    fetchJson('shared/data/traps.json')
]);

function spriteOf(kinds, kind) {
    const data = kinds[kind];
    return data && data.spriteName ? data.spriteName : null;
}

export const NpcMoveData = {
    Kinds: npcMoves,
    // Moving NPC kinds go past the number of NPC sprites (maps use kinds up
    // to 56, there are 32 sprites), so kinds cycle through the list.
    getSpriteName(kind) {
        const n = this.Kinds.length;
        return n ? spriteOf(this.Kinds, ((kind % n) + n) % n) : null;
    }
};

export const BlockData = {
    Kinds: blocks,
    getSpriteName(kind) {
        return spriteOf(this.Kinds, kind);
    }
};

const nodeKinds = {};
for (const data of nodes) nodeKinds[data.kind] = data;

export const NodeData = {
    Kinds: nodeKinds,
    getSpriteName(kind) {
        return spriteOf(this.Kinds, kind);
    }
};

export const TrapData = {
    Kinds: traps,
    getSpriteName(kind) {
        return spriteOf(this.Kinds, kind);
    }
};
