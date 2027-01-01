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

// The condition players were in when they left the world (world.left): their health,
// and what was still recharging. It isn't saved with the character, who would come
// back with everything full and ready, so logging out would be the quickest way to
// heal in a fight. Kept only until time alone would have done the same, which is a
// minute or so, and not over a restart of the server.

import { REGEN_MS } from '../core/constants.js';

class LeftPlayers {
    constructor() {
        this._left = new Map(); // character name -> what keep() makes
    }

    keep(player) {
        const now = Date.now();
        for (const [name, left] of this._left) if (left.until <= now) this._left.delete(name);

        const { hp, hpMax } = player.stats;
        // (the dead have paid for it, and come back as if revived)
        const missing = player.isDead ? 0 : hpMax - hp;
        const skills = player.skills.map((skill) => (skill.skillCooldown ? skill.skillCooldown.lastTime : 0));
        const { consumeReadyAt } = player.items;
        const until = Math.max(
            missing > 0 ? now + Math.ceil(missing / player.regenHp()) * REGEN_MS : 0,
            consumeReadyAt,
            ...player.skills.map((skill, i) => (skill.skillCooldown ? skills[i] + skill.skillCooldown.duration : 0))
        );
        if (until > now)
            this._left.set(player.name, { username: player.user.name, at: now, missing, skills, consumeReadyAt, until });
    }

    // For a player who is about to enter the world.
    restore(player) {
        const left = this._left.get(player.name);
        this._left.delete(player.name);
        const now = Date.now();
        if (!left || left.until <= now || left.username !== player.user.name) return;

        const { stats } = player;
        // They regain health as they would have in the world, out of the fight.
        const missing = left.missing - Math.floor((now - left.at) / REGEN_MS) * player.regenHp();
        if (missing > 0) {
            stats.hp = Math.max(1, stats.hpMax - missing);
            player.enteredHurt = true;
        }
        player.items.consumeReadyAt = left.consumeReadyAt;
        player.skills.forEach((skill, i) => {
            if (!skill.skillCooldown || !left.skills[i]) return;
            skill.skillCooldown.lastTime = left.skills[i];
            // The client doesn't know of it (packets/skillactionhandler.js).
            skill.rechargingUntil = left.skills[i] + skill.skillCooldown.duration;
        });
    }
}

export default LeftPlayers;
