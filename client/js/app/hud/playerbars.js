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

// How Types.Bars are shown: the elements in debug.html of the coloured part and
// of the text over it. A second bar goes under the health in #statbars, which has
// to be made higher for it (css/gui.css).
const BARS = {
    hp: { fill: '#health', text: '#healthtext', label: 'HP' }
};

export default class PlayerBars {
    constructor() {
        this.jqStatBars = $('#statbars'); // a bar's full width
        this.jqExp = $('#exp');
        this.jqExpBar = $('#expbar');
        this.jqExpLevel = $('#explevel');
    }

    // Follows the game from here on.
    listen(game) {
        game.onPlayerBarChange((bar, value, max) => this.setBar(bar, value, max));
        game.onPlayerHurt(() => this.blinkHealth());
        game.onPlayerExpChange((level, exp) => this.setExp(level, exp));
    }

    setBar(bar, value, max) {
        const shown = BARS[bar];
        if (!shown) return;
        const width = Math.round((this.jqStatBars.width() / max) * (value > 0 ? value : 0));
        $(shown.fill).css('width', width + 'px');
        $(shown.text).html(shown.label + ': ' + value + '/' + max);
    }

    blinkHealth() {
        const jqHealth = $(BARS.hp.fill);
        jqHealth.addClass('white');
        setTimeout(() => jqHealth.removeClass('white'), 500);
    }

    setExp(level, exp) {
        const levelStart = Types.expForLevel[level - 1];
        const nextLevel = Types.expForLevel[level];
        // The last level has no next one: a full bar.
        const ratio = nextLevel === undefined ? 1 : (exp - levelStart) / (nextLevel - levelStart);
        const percent = Utils.Percent(Utils.clamp(0, 1, ratio), 0);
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
