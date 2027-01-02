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

import Entity from './entity.js';
//import Utils from '../../shared/server/serverutils.js';
import { CHEST_KIND } from '../../shared/js/constants.js';
import Messages from '../net/message.js';
import { Types } from '../core/common.js';
import Area from '../area/area.js';
import ItemData from '../data/itemdata.js';
import NodeData from '../data/nodedata.js';
import Scheduler from '../core/scheduler.js';

class Node extends Entity {
    constructor(id, kind, x, y, map) {
        super(id, Types.EntityTypes.NODE, kind, x, y, map);

        this.stats = {};

        this.setDrops();

        // Chests are just Nodes spawned with the reserved Node.CHEST_KIND
        // kind -- same spawn/despawn/respawn/harvest machinery as ore &
        // tree nodes (die(), handleRespawn(), setDrops(), the generic
        // EntityArea respawn cycle), only the sprite, weapon type, drop
        // table and open duration differ.
        // What a node is (its sprite, name and drops) comes from its kind in
        // shared/data/nodes.json; its level only sets harvest time and loot
        // scaling. A map/entity area's spriteName can override the sprite
        // (Entity.spriteOverride).
        if (kind === Node.CHEST_KIND) {
            this.isChest = true;
            this.spawnDelay = 300000;
            this.harvestDuration = 1000;
        } else {
            this.spawnDelay = 60000;
        }
        this.setWeaponType('any');
    }

    // The tool it takes to harvest it: 'axe' or 'hammer'. 'any' (or nothing)
    // is its kind's own (nodes.json), so ore needs a hammer even where a map's
    // data says "any"; 'any' stays only for kinds that need no tool.
    setWeaponType(type) {
        const own = NodeData.Kinds[this.kind]?.weaponType;
        this.weaponType = type && type !== 'any' ? type : own || 'any';
    }

    getState() {
        return { ...this._getBaseState(), level: this.level, weaponType: this.weaponType };
    }

    onDeath(callback) {
        this.death_callback = callback;
    }

    die() {
        this.isDead = true;
        this.map.entities.sendNeighbours(this, new Messages.Despawn(this));

        this.handleRespawn();
        if (this.death_callback) {
            this.death_callback();
        }
    }

    setDrops(player) {
        this.drops = {};

        // Most kinds have a fixed drop table in nodes.json (Coal drops Coal...).
        const data = NodeData.Kinds[this.kind];
        if (data && data.drops) {
            for (const itemKind in data.drops)
                this.drops[itemKind] = data.drops[itemKind];
        }
        // A chest's drops scale with level (rounded up to the nearest 10) and
        // favor equipment/craft items whose modifier sits near that level band.
        else if (this.kind === Node.CHEST_KIND) {
            const dropLevel = Math.ceil(this.level / 10) * 10;

            for (const itemId in ItemData.Kinds) {
                const item = ItemData.Kinds[itemId];
                if (!item) continue;
                if (item.legacy === 1) continue;

                if (item.typemod === 'attack' || item.typemod === 'defense') {
                    switch (dropLevel) {
                        case item.modifier + 10:
                            this.drops[itemId] = 50;
                            break;
                        case item.modifier:
                            this.drops[itemId] = 20;
                            break;
                        case item.modifier - 10:
                            this.drops[itemId] = 5;
                            break;
                        case item.modifier - 20:
                            this.drops[itemId] = 1;
                            break;
                    }
                }
            }
        }
    }

    respawn() {
        this.isDead = false;
        this.droppedItem = false;
        this.map.entities.sendNeighbours(this, new Messages.Spawn(this));
    }

    handleRespawn() {
        const self = this;

        if (this.area && this.area instanceof Area) {
            // Respawn inside the area if part of a MobArea
            this.area.respawn(this, this.spawnDelay);
        } else {
            Scheduler.schedule(function () {
                self.respawn();
                if (self.respawnCallback) {
                    self.respawnCallback();
                }
            }, this.spawnDelay);
        }
    }
}

// Reserved Node "kind" that identifies a chest: the client tells chests from
// ore and trees by it.
Node.CHEST_KIND = CHEST_KIND;

export default Node;
