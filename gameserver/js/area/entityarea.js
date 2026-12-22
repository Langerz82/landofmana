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

import Area from './area.js';
import Scheduler from '../core/scheduler.js';
import { G_DEBUG } from '../core/constants.js';

class EntityArea extends Area {
    constructor(map, id, x, y, width, height, elipse, excludeId) {
        super(map, id, x, y, width, height, elipse, excludeId);
        this.entities = [];
    }

    addEntities(data, distApart) {
        for (let i=0; i < data.count; ++i) {
            let pos = null;
            if (G_DEBUG) console.info("distApart="+distApart);
            if (distApart > 0) {
                const nearby = this.getNearbyEntities(distApart);
                pos = this.map.entities.spaceEntityRandomApart(
                    distApart,
                    this._getRandomPositionInsideArea.bind(this, 100),
                    nearby
                );
            }
            else {
                pos = this._getRandomPositionInsideArea(100);
            }
            if (!pos) continue;

            data.x = pos.x;
            data.y = pos.y;
            if (G_DEBUG) console.info("addEntities data:"+JSON.stringify(data));
            const entity = this.map.entities.createEntity(data);
            entity.area = this;
            this.addToArea(entity);
        }
    }

    removeFromArea(entity) {
        const i = this.entities.findIndex((e) => e.id === entity.id);
        if (i < 0) return;
        this.entities.splice(i, 1);
    }

    addToArea(entity) {
        if (entity && entity.kind !== null) {
            this.entities.push(entity);
            entity.area = this;
        }
    }

    setNumberOfEntities(nb) {
        this.nbEntities = nb;
    }

    isEmpty() {
        return !this.entities.some(function (entity) {
            return !entity.isDead;
        });
    }

    isFull() {
        return !this.isEmpty() && this.nbEntities === this.entities.length;
    }

    respawn(entity, delay) {
        const self = this;
        delay = entity.spawnDelay || delay;

        this.removeFromArea(entity);

        Scheduler.schedule(function () {
            const pos = self.map.entities.spaceEntityRandomApart(
                2,
                self._getRandomPositionInsideArea.bind(self, 20),
                self.entities
            );

            if (pos) {
                entity.spawnX = pos.x;
                entity.spawnY = pos.y;
                entity.setPosition(pos.x, pos.y);
            }

            entity.respawn();
            // FIX: back in the area's list. After its first respawn a node was no
            // longer kept apart from the others, and could appear right on top of
            // one. (Not if it was removed from the map meanwhile.)
            if (self.map.entities.getEntityById(entity.id) === entity && entity.area === self)
                self.addToArea(entity);
        }, delay);
    }
}

export default EntityArea;
