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

// The target frame, under the player's: name, level and health of what the
// player is fighting, or has the mouse over.
import MobData from '../../data/mobdata.js';
import Mob from '../../entity/mob.js';
import Types from '../../../shared/js/gametypes.js';

const FULL_WIDTH = 60; // of the health bar, before the UI scale

// These never show the frame.
const NO_FRAME = [Types.EntityTypes.NODE, Types.EntityTypes.NPCSTATIC, Types.EntityTypes.NPCMOVE];

function displayName(target) {
    const mobData = target instanceof Mob && MobData.Kinds[target.kind];
    return mobData ? mobData.name || mobData.key : target.name;
}

export default class TargetFrame {
    constructor() {
        this.jqFrame = $('#target');
        this.jqName = $('#target .name');
        this.jqHealth = $('#target-health');
        this.jqHealthText = $('#target-healthtext');
    }

    // Follows the game's player from here on.
    listen(game) {
        this.fullWidth = FULL_WIDTH * game.renderer.getUiScaleFactor();
        game.player.onSetTarget((target) => this.show(target));
        game.player.onRemoveTarget(() => this.hide());
        game.onUpdateTarget((target) => this.setHealth(target.stats));
    }

    show(target) {
        if (NO_FRAME.includes(target.type)) {
            this.hide();
            return;
        }
        if (!target.name || !target.stats || !(target.stats.hpMax > 0)) return;

        this.jqName.text(displayName(target).capitalizeFirstLetter() + ' Lv' + target.level);
        if (target.stats.hp) this.setHealth(target.stats);
        else this.jqHealth.css('width', this.fullWidth + 'px');
        this.jqFrame.fadeIn('fast');
    }

    hide() {
        this.jqFrame.fadeOut('fast');
    }

    setHealth({ hp, hpMax }) {
        this.jqHealth.css('width', Math.round((hp / hpMax) * this.fullWidth) + 'px');
        this.jqHealthText.html('HP: ' + hp + '/' + hpMax);
    }
}
