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

import Trap from './trap.js';
import Timer from '../../shared/server/timer.js';
import { G_TILESIZE } from '../core/constants.js';

// FIX/DEAD CODE: TrapGroup is never instantiated anywhere in the codebase --
// only area/traparea.js's addRandomGroup() constructs one, and TrapArea
// itself is never instantiated either (map/mapmanager.js explicitly leaves
// both unwired; see the NOTE there and in entity/trap.js). Treat this whole
// file as not-implemented until TrapArea is actually wired into
// mapmanager.js and Messages.SwapSprite (trap.js's on()/off()) is
// implemented for real.
class TrapGroup {
    constructor(kind, x, y, width, height, map, damage, interval) {
        this.kind = kind;
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
        this.traps = [];
        this.entities = {};
        this.map = map;
        this.damaging = false;
        this.switchTimer = new Timer(interval || 1000);
        this.damage = damage || 0;
        this.damageInterval = 1000;

        this.generateTraps();
    }

    generateTraps() {
        const width = this.width;
        const height = this.height;

        const startID = this.map.entities.entityCount;

        let id = 0;
        let blockName;
        for (let j = 0; j < height; ++j) {
            for (let i = 0; i < width; ++i) {
                id = startID + (width * j + i);
                blockName = 'trap' + id + '-' + j + '_' + i;

                const trap = new Trap(
                    id,
                    this.kind,
                    (this.x + i) * G_TILESIZE,
                    (this.y + j) * G_TILESIZE,
                    this.map,
                    this,
                    blockName,
                    i,
                    j
                );
                this.map.entities.addEntity(trap);
                this.traps.push(trap);
            }
        }

        this.map.entities.entityCount += width * height;
    }

    isTouching(entity) {
        const ts = G_TILESIZE;
        const half = ts >> 1;
        const left = this.x * ts - half;
        const right = (this.x + this.width) * ts + half;
        const top = this.y * ts - half;
        const bottom = (this.y + this.height) * ts + half;

        return (
            entity.x >= left &&
            entity.x <= right &&
            entity.y >= top &&
            entity.y <= bottom
        );
    }

    update(entity) {
        const dmg = this.damaging;

        if (this.switchTimer.isOver()) this.damaging = !this.damaging;

        if (dmg !== this.damaging) {
            if (this.damaging) {
                for (const trap of this.traps) {
                    trap.on();
                }
            } else {
                for (const trap of this.traps) {
                    trap.off();
                }
            }
        }

        if (!this.damaging) return;

        if (!this.isTouching(entity)) return;

        let victim = null;
        for (const trap of this.traps) {
            if (trap.isOverEntity(entity)) {
                victim = entity;
                break;
            }
        }

        const id = entity.id;

        if (!victim) {
            this.entities[id] = null;
            return;
        }

        if (Object.hasOwn(this.entities, id) && this.entities[id]) {
            if (this.entities[id].isOver()) entity.onDamage(this, this.damage);
        } else {
            entity.onDamage(this, this.damage);
            this.entities[id] = new Timer(this.damageInterval);
        }
    }
}

export default TrapGroup;
