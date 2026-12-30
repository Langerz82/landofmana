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

import Character from './character/character.js';
import { mixin } from '../../shared/js/mixin.js';
import SharedMob from '../../shared/js/entity/mob.js';
import MobData from '../data/mobdata.js';
import Utils from '../utils.js';

export default class Mob extends Character {
    constructor(id, type, map, kind, name, level) {
        super(id, type, map, kind);

        this.data = MobData.Kinds[this.kind];

        this.idleSpeed = Utils.randomRangeInt(
            ~~((this.data.idleSpeed * 2) / 3),
            ~~((this.data.idleSpeed * 4) / 3)
        );

        this.title = this.data.name;

        this.initMob();
        this.setLevelStats(level || this.data.level);
        this.stats.hp = this.data.hp * this.level;
        this.stats.hpMax = this.data.hp * this.level;
    }

    getSpriteName() {
        const data = MobData.Kinds[this.kind];
        return data ? data.spriteName : null;
    }
}

mixin(Mob, SharedMob);
