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

// Converted from AMD (define) + Class.extend to a native ES6 module/class.
import Character from './character/character.js';
import QH from '../questhandler.js';
import NpcData from '../data/npcdata.js';

export default class NpcStatic extends Character {
    constructor(id, type, map, kind, name) {
        super(id, type, map, kind, 1);
        this.talkIndex = 0;
        this.name = name || NpcData.Kinds[this.kind].title;
    }

    getSpriteName() {
        const data = NpcData.Kinds[this.kind];
        if (!data) return null;
        // An NPC is drawn with the sprite named by its uid, unless its
        // npcs.json entry names a different one in spriteName.
        return data.spriteName || data.uid;
    }
}
