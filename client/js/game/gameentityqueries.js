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

// Read-only entity/grid lookups: getEntityAt/getMobAt/getPlayerAt/etc, isXAt predicates, forEach*
// iteration helpers. Added to Game.prototype by game.js.
import { StoryMode } from '../quest/story.js';
import Mob from '../entity/mob.js';
import Player from '../entity/player/player.js';
import NpcMove from '../entity/npcmove.js';
import NpcStatic from '../entity/npcstatic.js';
import Node from '../entity/node.js';
import { G_TILESIZE } from '../constants.js';
import Types from '../../shared/js/gametypes.js';
import ItemTypes from '../../shared/js/itemtypes.js';

export function installGameEntityQueries(proto) {
    // Ids are numbers everywhere: packet handlers convert them with Number()
    // when they read the packet, and entities are stored under numeric ids.
    proto.entityIdExists = function (id) {
        return this.entities.has(id);
    };

    proto.getEntityById = function (id) {
        const entity = this.entities.get(id);
        if (entity) return entity;
        if (this.items) return this.items[id];
    };

    // npcQuestIds of the NPCs the player should return to (guide arrows): a
    // quest of theirs with an uncollected reward (this.questReturn), or a
    // collect-items quest whose items are all gathered and only need handing in.
    proto.getQuestReturnIds = function () {
        const ids = Object.assign({}, this.questReturn);
        // A story NPC that still has to say who to see next.
        if (this.story && this.story.mode === StoryMode.RETURN) ids[this.story.npcQuestId] = true;
        const quests = (this.player && this.player.quests) || {};
        for (const q of Object.values(quests)) {
            if (
                q &&
                q.type === Types.QuestType.GETITEMKIND &&
                q.status !== Types.QuestStatus.COMPLETE &&
                q.object2 &&
                q.object2.count > 0 &&
                q.count >= q.object2.count
            )
                ids[q.npcQuestId] = true;
        }
        return ids;
    };

    // An NPC's quest state for the guide arrows / name colour:
    //   'return'    -- go back to it (quest done / items to hand in)
    //   'story'     -- the main story leads to it
    //   'available' -- it has a new quest for the player
    //   'none'      -- its quest is in progress, or nothing more for us
    // `returns` (getQuestReturnIds()) can be passed in when already computed.
    proto.getNpcGuideState = function (npc, returns) {
        const qid = npc.npcQuestId;
        if ((returns || this.getQuestReturnIds())[qid]) return 'return';
        if (this.npcNoQuests && this.npcNoQuests[qid]) return 'none';
        const quests = (this.player && this.player.quests) || {};
        for (const q of Object.values(quests)) {
            if (q && q.npcQuestId === qid && q.status !== Types.QuestStatus.COMPLETE)
                return 'none';
        }
        return this.story && this.story.leadsTo(qid) ? 'story' : 'available';
    };

    proto.getNpcByQuestKind = function (npcQuestId) {
        for (let id in this.npc) {
            const entity = this.npc[id];
            if (entity.npcQuestId === npcQuestId) {
                return entity;
            }
        }
        return null;
    };

    /**
     * Loops through all the entities currently present in the game.
     * @param {Function} callback The function to call back (must accept one entity argument).
     */
    proto.forEachEntity = function (callback, cond) {
        cond =
            cond ||
            function (e) {
                return true;
            };
        for (const entity of this.entities.values()) {
            if (cond(entity)) callback(entity);
        }
    };

    proto.getEntitiesAround = function (x, y, ts, unInclude = []) {
        ts = ts || G_TILESIZE;
        const pos = [
            [x + ts, y],
            [x - ts, y],
            [x, y + ts],
            [x, y - ts]
        ];
        let entity = null;
        const entities = [];
        for (let p of pos) {
            entity = this.getEntityAt(p[0], p[1]);
            if (entity && unInclude.indexOf(entity) === -1)
                entities.push(entity);
        }
        return entities;
    };

    /**
     * Returns the entity located at the given position on the world grid.
     * @returns {Entity} the entity located at (x, y) or null if there is none.
     */
    proto.getEntityAt = function (x, y) {
        if (!this.currentMap.mapLoaded) return null;

        // Only the entities on screen, so a plain scan is fast enough.
        const entities = this.camera.entities;
        let entity = null;
        for (let k in entities) {
            entity = entities[k];
            if (!entity) continue;

            if (entity.isOverPosition(x, y)) return entity;
        }
        return null;
    };

    proto.getMobAt = function (x, y) {
        const entity = this.getEntityAt(x, y);
        if (entity && entity instanceof Mob) {
            return entity;
        }
        return null;
    };

    proto.getPlayerAt = function (x, y) {
        const entity = this.getEntityAt(x, y);
        if (entity && entity instanceof Player && entity !== this.player) {
            return entity;
        }
        return null;
    };

    proto.getNpcAt = function (x, y) {
        const entity = this.getEntityAt(x, y);
        if (
            entity &&
            (entity instanceof NpcMove || entity instanceof NpcStatic)
        ) {
            return entity;
        }
        return null;
    };

    proto.getChestAt = function (x, y) {
        const entity = this.getEntityAt(x, y);
        if (
            entity &&
            entity instanceof Node &&
            entity.kind === Node.CHEST_KIND
        ) {
            return entity;
        }
        return null;
    };

    // The item on the ground at a point of the map (in pixels). Of several on one
    // tile, potions / burgers come first.
    proto.getItemAt = function (x, y) {
        const items = Object.values(this.items || {}).filter(
            (item) => this.entities.has(item.id) && item.isOverPosition(x, y)
        );
        return items.find((item) => ItemTypes.isConsumableItem(item.kind)) || items[0] || null;
    };

    proto.isMobAt = function (x, y) {
        return this.getMobAt(x, y) !== null;
    };

    proto.isPlayerAt = function (x, y) {
        return this.getPlayerAt(x, y) !== null;
    };

    proto.isItemAt = function (x, y) {
        return this.getItemAt(x, y) !== null;
    };

    proto.isNpcAt = function (x, y) {
        return this.getNpcAt(x, y) !== null;
    };

    proto.isChestAt = function (x, y) {
        return this.getChestAt(x, y) !== null;
    };
}
