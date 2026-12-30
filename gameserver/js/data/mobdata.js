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

import '../core/serverflag.js';
import Mobs from '../../shared/data/mobs.json' with { type: 'json' };
import { buildMobData } from '../../shared/js/data/mobdata.js';

const { Properties, Kinds } = buildMobData(Mobs);

const isMob = function (kind) {
    return Kinds[kind] ? true : false;
};

const forEachMobKind = function (callback) {
    for (const k in Kinds) {
        callback(Kinds[k][0], k);
    }
};

const getByLevelRange = function (min, max) {
    let levelRange = [];
    for (const k in Kinds) {
        const mobKind = Kinds[k];
        if (mobKind.level > 0 && mobKind.level >= min && mobKind.level <= max)
            levelRange.push(mobKind);
        else if (
            mobKind.minLevel > 0 &&
            mobKind.maxLevel > 0 &&
            ((min >= mobKind.minLevel && min <= mobKind.maxLevel) || //&&
                (max >= mobKind.minLevel && max <= mobKind.maxLevel))
        )
            levelRange.push(mobKind);
    }
    return levelRange;
};

export { Properties, Kinds, isMob, forEachMobKind, getByLevelRange };
export default { Properties, Kinds, isMob, forEachMobKind, getByLevelRange };
