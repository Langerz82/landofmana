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

// The player's own bars: portrait and health (top left), exp (along the bottom).
import { game } from '../../context.js';
import PlayerAnim from '../../sprite/playeranim.js';
import Types from '../../../shared/js/gametypes.js';
import Utils from '../../utils.js';

export default class PlayerBars {
    constructor() {
        this.jqStatBars = $('#statbars'); // the health bar's full width
        this.jqHealth = $('#health');
        this.jqHealthText = $('#healthtext');
        this.jqExp = $('#exp');
        this.jqExpBar = $('#expbar');
        this.jqExpLevel = $('#explevel');
    }

    // Follows the game from here on.
    listen(game) {
        game.onPlayerHealthChange((hp, hpMax) => this.setHealth(hp, hpMax));
        game.onPlayerHurt(() => this.blinkHealth());
        game.onPlayerExpChange((level, exp) => this.setExp(level, exp));
    }

    setHealth(hp, hpMax) {
        const width = Math.round((this.jqStatBars.width() / hpMax) * (hp > 0 ? hp : 0));
        this.jqHealth.css('width', width + 'px');
        this.jqHealthText.html('HP: ' + hp + '/' + hpMax);
    }

    blinkHealth() {
        this.jqHealth.addClass('white');
        setTimeout(() => this.jqHealth.removeClass('white'), 500);
    }

    setExp(level, exp) {
        const levelStart = Types.expForLevel[level - 1];
        const expInLevel = exp - levelStart;
        const expForLevelUp = Types.expForLevel[level] - levelStart;

        if (!expInLevel && !expForLevelUp) {
            this.jqExp.css('width', '0px');
            this.jqExpBar.attr('title', 'Exp: 0%').html('Exp: 0%');
            return;
        }

        const percent = Utils.Percent(Utils.clamp(0, 1, expInLevel / expForLevelUp), 0);
        this.jqExp.css('width', percent);
        this.jqExpBar.attr('title', 'Exp: ' + percent).html('Exp: ' + percent);
        this.jqExpLevel.html(level);
    }

    // The portrait: the player's armor and weapon as they look now. Not on phones.
    showLook() {
        const player = game.player;
        if (!player || game.isMobile) return;

        const anim = new PlayerAnim();
        anim.addSprite(player.getSprite(0));
        anim.addSprite(player.getSprite(1));
        anim.setHTML(['#characterLookArmor2', '#characterLookWeapon2']);
        anim.showHTML('#characterLook2', 2, 2);
        anim.idle(Types.Orientations.DOWN);
        anim.show();
    }
}
