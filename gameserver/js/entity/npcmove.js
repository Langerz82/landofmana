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
import EntityQuests from '../quests/entityquests.js';
import Utils from '../../shared/server/serverutils.js';
import { Types } from '../core/common.js';
import QuestData from '../data/questdata.js';
import { registerQuestNpc } from '../quests/questtext.js';
import { G_NPC_QUEST_ID_MAP_OFFSET } from '../core/constants.js';
import NPCnames from '../../data/npc_names.json' with { type: 'json' };

class NpcMove extends Character {
    constructor(id, kind, x, y, map) {
        super(id, Types.EntityTypes.NPCMOVE, kind, x, y, map);

        this.armor = 0;
        this.weapon = 0;

        this.gender = kind % 2;
        this.setMoveRate(350);

        this.name = NPCnames[kind % NPCnames.length];

        const callbacks = this.map.entities.world.npcMoveCallback;
        callbacks.setCallbacks(this);

        this.entityQuests = new EntityQuests(this);
        this.npcQuestId = this.questMapIndex * G_NPC_QUEST_ID_MAP_OFFSET + this.id;
        registerQuestNpc(this);
        // The quests this NPC offers: every quest whose id names it -- its
        // map index and entity id (questid.js, data/questdata.js).
        this.setQuests(QuestData.questsForNpc(this.questMapIndex, this.id));
    }

    setQuests(quests) {
        this.entityQuests.quests = {};
        for (const qid of quests) {
            this.entityQuests.quests[qid] = QuestData.Data[qid];
        }
    }

    getState() {
        // DANGER - if questhandler variable changes so should this.
        // TODO
        return this._getBaseState().concat(this.npcQuestId);
    }

    talk(player) {
        const self = this;
        const self_player = player;

        let res = false;
        player.quests.forQuestsType(Types.QuestType.GETITEMKIND, function (q) {
            if (self.entityQuests.ownsQuest(self_player, q)) {
                const stale = q.npcQuestId !== self.npcQuestId;
                q.npcQuestId = self.npcQuestId;
                if (self_player.quests.questAboutItemComplete(q, null)) {
                    res = true;
                } else if (stale) {
                    self_player.quests.progressQuest(q);
                    res = true;
                }
            }
        });
        if (res) return;

        if (Object.keys(this.entityQuests.quests).length === 0) {
            this.entityQuests.dynamicQuests(player);
        } else {
            if (this.entityQuests.hasQuest(player)) {
                return;
            }

            // Done with this one, and not yet told where to go next.
            if (this.entityQuests.giveSignOff(player)) return;

            const newQid = this.entityQuests.getNextQuestId(player);

            if (!newQid) {
                this.entityQuests.sendNoQuest(player);
                return;
            }

            this.entityQuests.offerQuest(player, newQid);
        }
    }

    randomMove() {
        if (!this.hasTarget() && !this.isDead && !this.isMoving()) {
            const canRoam = Utils.randomRangeInt(0, 100) === 1;
            if (
                !canRoam ||
                this.map.entities.getPlayerAroundCount(this, 20) === 0
            )
                return;
            const pos = this.map.getRandomPosition();
            if (pos && !(pos.x === this.x && pos.y === this.y)) {
                this.go(pos.x, pos.y);
            }
        }
    }

    checkMove(time) {
        if (this.isDead) return;

        if (!this.freeze && this.isMoving() && this.canMove()) {
            this.nextStep();
        }
    }
}

export default NpcMove;
