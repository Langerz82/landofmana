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

// Creating entities on a map: mobs, NPCs, nodes, blocks and items, from map
// data or code. Mixed into MapEntities (map/mapentities.js), so these work on
// its registries directly.

import { CONNECTION_ID_MIN } from '../../shared/server/ids.js';
import NpcStatic from '../entity/npcstatic.js';
import NpcMove from '../entity/npcmove.js';
import Utils from '../../shared/server/serverutils.js';
import { ItemTypes } from '../core/common.js';
import Block from '../entity/block.js';
import Mob from '../entity/mob/mob.js';
import Item from '../entity/item.js';
import Node from '../entity/node.js';
import ItemRoom from '../items/itemroom.js';
import { Types } from '../core/common.js';
import { G_TILESIZE } from '../core/constants.js';

export default class MapEntityFactory {
    spawnNpcs(count) {
        for (let i = 0; i < count; ++i) {
            this._createNpc('Npc' + i);
        }
    }
    _createNpc(name) {
        const self = this;

        const pos = this.spaceEntityRandomApart(2, function () {
            return self.map.getRandomPosition();
        });

        return self.addNpcMove(0, pos.x, pos.y);
    }
    createEntity(data) {
        let entity = null;
        if (data.type === Types.EntityTypes.MOB) {
            entity = this.addMob(data.kind, data.x, data.y, null);
            if (data.level)
                entity.level = data.level;
            if (data.spriteName) entity.spriteOverride = data.spriteName;
        }
        else if (data.type === Types.EntityTypes.ITEM ||
            data.type === Types.EntityTypes.ITEMLOOT)
        {
            let itemRoom = new ItemRoom([data.kind, 1, null, null, 0]);
            if (data.durability)
                itemRoom.itemDurability = data.durability;
            if (data.durabilityMax)
                itemRoom.itemDurabilityMax = data.durabilityMax;
            if (data.count)
                itemRoom.itemNumber = data.count;

            entity = this.createItem(
                itemRoom,
                data.x,
                data.y
            );
            this.addItem(entity);
        }
        else if (data.type === Types.EntityTypes.NPCMOVE ||
            data.type === Types.EntityTypes.NPCSTATIC)
        {
            if (data.type === Types.EntityTypes.NPCMOVE) {
                entity = this.addNpcMove(data.kind, data.x, data.y);
            }
            if (data.type === Types.EntityTypes.NPCSTATIC) {
                entity = this.addNpcStatic(data.kind, data.x, data.y);
            }
            if (entity) {
                if (data.name) entity.name = data.name;
                if (data.spriteName) entity.spriteOverride = data.spriteName;
                // An NPC's quests come from their ids (map index + entity
                // id, questid.js), set when it's created -- not from a
                // "quests" list here.
            }
        }
        else if (data.type === Types.EntityTypes.BLOCK) {
            entity = this.addBlock(data.kind, data.x, data.y, null, null);
            if (data.name) entity.name = data.name;
            if (data.spriteName) entity.spriteOverride = data.spriteName;
        }
        else if (data.type === Types.EntityTypes.NODE) {
            entity = this.addNode(data.kind, data.x, data.y);
            entity.level = data.level || 1;
            if (data.name) entity.name = data.name;
            if (data.spriteName) entity.spriteOverride = data.spriteName;
            if (data.weaponType) entity.weaponType = data.weaponType;
            entity.setDrops();
        }
        return entity;
    }
    // The id for a new entity: the next one up. Ids stay below the players'
    // (shared/server/ids.js); once they run out -- every item dropped takes
    // one -- they start again above the ones the map was loaded with, skipping
    // those in use.
    nextEntityId() {
        do {
            ++this.entityCount;
            if (this.entityCount >= CONNECTION_ID_MIN)
                this.entityCount = (this.firstDropId || 0) + 1;
        } while (this.entities.has(this.entityCount));
        return this.entityCount;
    }
    spawnEntities(map) {
        const self = this;

        Object.values(self.map.spawnEntities || {}).forEach(function (data) {
            self.createEntity(data);
        });
    }
    addBlock(kind, x, y, area, blockName) {
        // Every placed entity sits on the centre of its tile (x/y is an
        // entity's centre point), same as _addNpc() below.
        const pos = Utils.fixGridPosition(G_TILESIZE, x, y);
        const block = new Block(
            this.nextEntityId(),
            kind,
            pos.x,
            pos.y,
            this.map,
            area,
            blockName,
        );

        this.addEntity(block);
        this.blocks.set(block.id, block);
        return block;
    }
    addMob(kind, x, y, area) {
        // Snap to the tile centre (see addBlock()).
        const pos = Utils.fixGridPosition(G_TILESIZE, x, y);
        const mob = new Mob(
            this.nextEntityId(),
            kind,
            pos.x,
            pos.y,
            this.map,
            area
        );
        mob.mobAI = this.mobAI;

        this.addEntity(mob);
        this.mobs.set(mob.id, mob);

        this.world.mobCallback.setCallbacks(mob);

        return mob;
    }
    _addNpc(NpcClass, targetMap, kind, x, y) {
        const pos = Utils.fixGridPosition(G_TILESIZE, x, y);
        const npc = new NpcClass(
            this.nextEntityId(),
            kind,
            pos.x,
            pos.y,
            this.map
        );

        this.addEntity(npc);
        targetMap.set(npc.id, npc);

        return npc;
    }
    addNpcStatic(kind, x, y) {
        return this._addNpc(NpcStatic, this.npcs, kind, x, y);
    }
    addNpcMove(kind, x, y) {
        return this._addNpc(NpcMove, this.npcplayers, kind, x, y);
    }
    addNode(kind, x, y, level, type) {
        // Snap to the tile centre (see addBlock()).
        const pos = Utils.fixGridPosition(G_TILESIZE, x, y);
        const node = new Node(
            this.nextEntityId(),
            kind,
            pos.x,
            pos.y,
            this.map,
            level,
            type
        );

        this.addEntity(node);
        return node;
    }
    createItem(itemRoom, x, y) {
        // The map is loaded by the time anything is dropped.
        if (this.firstDropId === undefined) this.firstDropId = this.entityCount;
        const id = this.nextEntityId();
        let item = null;

        let type = Types.EntityTypes.ITEM;
        if (ItemTypes.isLootItem(itemRoom.itemKind))
            type = Types.EntityTypes.ITEMLOOT;
        item = new Item(type, id, itemRoom, x, y, this.map);
        this.addItem(item);

        return item;
    }
    addStaticItem(map, item) {
        const self = this;

        item.isStatic = true;
        item.onRespawn(() => self.addItem(item));

        return self.addItem(item);
    }
}
