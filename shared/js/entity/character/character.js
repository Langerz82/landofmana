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

// What a character (player, mob, walking NPC) starts with, and its death. Mixed
// into Character on both sides (js/entity/character/character.js), with
// charactercombat.js and charactertargeting.js.
import { IS_SERVER } from '../../serverflag.js';
import Types from '../../gametypes.js';

export default class SharedCharacter {
    // The fields of a character, for its constructor.
    initCharacter() {
        this.orientation = 2; // DOWN

        // Combat
        this.target = null;

        // Health, and any other bar
        this.stats = {};
        for (const bar of Types.Bars) this.stats[bar] = this.stats[bar + 'Max'] = 0;

        // Modes
        this.isDead = false;
        this.freeze = false;
    }

    die(attacker) {
        // SECURITY: before forceStop(), which runs an attack queued while
        // walking -- a player killed on the move must not get a last hit in.
        if (IS_SERVER) this.isDead = true;
        this.forceStop();
        this.removeTarget();
        // The client plays the death first: dead() comes after it.
        if (!IS_SERVER) this.isDying = true;
        this.freeze = true;
        clearTimeout(this.moveTimeout);

        if (IS_SERVER) {
            this.removeAttackers();
            this.endEffects();
        }

        if (this.death_callback) {
            this.death_callback(attacker);
        }
    }
}
