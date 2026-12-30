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

import '../serverflag.js';
import fetchJson from '../lib/fetchjson.js';
import { buildSkills } from '../../shared/js/data/skilldata.js';

class EffectType {
    constructor(isTarget, phase, stat, modValue) {
        this.entity = null;
        this.isTarget = isTarget;
        this.phase = phase;
        this.stat = stat;
        this.modValue = modValue || 0;
        this.active = false;
    }
}

const Skill = {};
Skill.Data = buildSkills(await fetchJson('shared/data/skills2.json'), EffectType);

Skill.jqShowSkill = function (jq, skillId, jqn, size) {
    const scale = 3;
    size = size || 1;
    size = size * 0.66;
    const position = Skill.Data[skillId].iconOffset;
    jq.css({
        'background-image': 'url("img/' + scale + '/misc/skillicons.png")',
        'background-position':
            -position[0] * 24 * scale * size +
            'px ' +
            -position[1] * 24 * scale * size +
            'px',
        'background-repeat': 'no-repeat',
        'background-size': 1080 * size + 'px ' + 1008 * size + 'px '
    });
    if (jqn) {
        jqn.html('');
    }
};

export default Skill;
