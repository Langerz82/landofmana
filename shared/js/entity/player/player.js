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

// What a player is on both sides: weapon range, bars, a carried block. Mixed into
// Player (js/entity/player/player.js of each).
import ItemTypes from '../../itemtypes.js';

export default class SharedPlayer {
    isArcher() {
        const weapon = this.items.getWeapon();
        return !!(weapon && ItemTypes.isArcherWeapon(weapon.itemKind));
    }

    setRange() {
        this.setAttackRange(this.isArcher() ? 10 : 1);
    }

    // BALANCE: Health/Energy points are the main source, with level worth less
    // per point (40 vs 20) so HP still keeps pace with mob damage
    // (MobCombat.baseDamage) for players who skip Health. Worth much more per
    // point, a health/defense build is near-unkillable. Even spread: ~300 HP at
    // lv1, ~2050 at lv25, ~3550 at lv50.
    //
    // The server's value counts, and it sends it. The client has no `health`
    // until its stats arrive, and until then goes by the last value sent.
    getHpMax() {
        if (this.stats.health == null) return this.stats.hpMax;
        return 200 + this.level * 20 + this.stats.health * 40;
    }

    // Same curve as HP so Energy and Health points are worth the same.
    getEpMax() {
        if (this.stats.energy == null) return this.stats.epMax;
        return 200 + this.level * 20 + this.stats.energy * 40;
    }

    // A block being carried goes where the player does, in front of them.
    moveHeldBlock() {
        if (!this.holdingBlock) return;
        const pos = this.getTilePositionNextTo();
        this.holdingBlock.setPosition(pos[0], pos[1]);
    }
}
