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

import Messages from '../net/message.js';
import { GOLD_MAX } from '../entity/player/playeritems.js';
import { isNearServiceNpc } from './servicenpc.js';

// Split out of itemactionhandler.js -- handleGold and handleStatAdd don't
// actually manipulate an item entity or an inventory slot the way
// handleItemSlot/handleLoot/handleAppearanceUnlock/handleLookUpdate do; gold
// is currency (player.items.gold, but conceptually a resource pool, not an
// item) and stat points are the player's own attributes (player.stats).
// Grouping them here as "packets that spend/allocate a player resource"
// instead of leaving them under "item actions" keeps that file's name
// honest. Same constructor(packetHandler) convention as the other
// split-out handlers.
class PlayerHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.player = this.ph.player;
        this.world = this.ph.world;
    }

    handleGold(message) {
        // Bank gold transfers only at a Bank NPC (see servicenpc.js).
        if (!isNearServiceNpc(this.player, 'Bank')) return;
        const type = parseInt(message[0]),
            gold = parseInt(message[1]),
            type2 = parseInt(message[2]);

        if (type !== 0 && type !== 1) return;

        if (gold < 0) return;

        if (gold > 9999999) {
            this.ph.sendPlayer(new Messages.Notify('GOLD', 'MAX_TRANSFER'));
            return;
        }

        if (gold > this.player.items.gold[type]) {
            this.ph.sendPlayer(
                new Messages.Notify('GOLD', 'INSUFFICIENT_GOLD')
            );
            return;
        }

        // Don't move more than the destination can hold -- modifyGold()
        // clamps at GOLD_MAX, which would silently destroy the excess.
        if (
            (type2 === 0 || type2 === 1) &&
            type2 !== type &&
            this.player.items.gold[type2] + gold > GOLD_MAX
        ) {
            this.ph.sendPlayer(new Messages.Notify('GOLD', 'MAX_TRANSFER'));
            return;
        }

        // Transfer to bank.
        if (type === 0 && type2 === 1) {
            if (this.player.items.modifyGold(-gold, 0))
                this.player.items.modifyGold(gold, 1);
        }

        // Withdraw from bank.
        if (type === 1 && type2 === 0) {
            if (this.player.items.modifyGold(-gold, 1))
                this.player.items.modifyGold(gold, 0);
        }
    }

    handleStatAdd(message) {
        const attribute = parseInt(message[0]),
            points = parseInt(message[1]);
        const p = this.player;

        if (points < 0 || points > p.stats.free) return;

        if (attribute <= 0 || attribute > 4) return;

        let alterBars = false;
        switch (attribute) {
            case 1:
                p.stats.attack += points;
                break;
            case 2:
                p.stats.defense += points;
                break;
            case 3:
                p.stats.health += points;
                alterBars = true;
                break;
            case 4:
                p.stats.luck += points;
                break;
        }
        p.stats.free -= points;

        if (alterBars) {
            // EXPLOIT FIX: setHpMax() / setEpMax() also refill the bars, so
            // every Health point was an instant full heal, even in a fight.
            // Only a player already at full health stays full.
            const { hp } = p.stats;
            const wasFull = p.hasFullHealth();
            p.setHpMax();
            if (!wasFull) p.stats.hp = hp;
        }

        this.ph.sendPlayer(new Messages.StatInfo(p));
    }
}

export default PlayerHandler;
