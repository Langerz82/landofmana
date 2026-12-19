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
// elsewhere: moving NPCs, blocks and traps. Each file is an array indexed by
// kind (like shared/data/npcs.json), and each entry's `spriteName` is the
// sprite that kind is drawn with -- so the client looks sprites up instead of
// building their names from the kind.
import fetchJsonSync from '../lib/fetchjsonsync.js';

function spriteOf(kinds, kind) {
    const data = kinds[kind];
    return data && data.spriteName ? data.spriteName : null;
}

export const NpcMoveData = {
    Kinds: fetchJsonSync('shared/data/npcmoves.json'),
    // Moving NPC kinds go past the number of NPC sprites (maps use kinds up
    // to 56, there are 32 sprites), so kinds cycle through the list.
    getSpriteName(kind) {
        const n = this.Kinds.length;
        return n ? spriteOf(this.Kinds, ((kind % n) + n) % n) : null;
    }
};

export const BlockData = {
    Kinds: fetchJsonSync('shared/data/blocks.json'),
    getSpriteName(kind) {
        return spriteOf(this.Kinds, kind);
    }
};

export const TrapData = {
    Kinds: fetchJsonSync('shared/data/traps.json'),
    getSpriteName(kind) {
        return spriteOf(this.Kinds, kind);
    }
};
