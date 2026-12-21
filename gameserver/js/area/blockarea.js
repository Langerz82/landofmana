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

import EntityArea from './entityarea.js';
import Block from '../entity/block.js';
import Utils from '../utils.js';
import { G_TILESIZE } from '../constants.js';

class BlockArea extends EntityArea {
    constructor(map, id, x, y, width, height, elipse) {
        super(map, id, x, y, width, height, elipse);
        this.blocks = [];
        this.players = {};
    }

    initArea(kind, width, height) {
        const startID = this.map.entities.entityCount;

        this.numX = width;

        let id = 0;
        let blockName;
        for (let j = 0; j < height; ++j) {
            for (let i = 0; i < width; ++i) {
                id = startID + (width * j + i);
                blockName = 'block' + kind + '-' + j + '_' + i;

                const x = this.x + i * G_TILESIZE;
                const y = this.y + j * G_TILESIZE;
                let block = this.map.entities.addBlock(kind, x, y, this, blockName);
                this.blocks.push(block);
            }
        }
        this.map.entities.entityCount += width * height;
    }

    randomizeBlocks(distApart) {
        const self = this;
        const nearby = self.getNearbyEntities(distApart);
        for (const i in this.blocks) {
            const block = this.blocks[i];
            const pos = this.map.entities.spaceEntityRandomApart(
                distApart,
                self._getRandomPositionInsideArea.bind(self, 30),
                nearby
            );
            if (pos) {
                // Tile centre, not its top-left corner (x/y is an
                // entity's centre point).
                const c = Utils.fixGridPosition(G_TILESIZE, pos.x, pos.y);
                block.setPosition(c.x, c.y);
            } else {
                console.error('BlockArea - randomizeBlocks: failed.');
            }
        }
    }

    isCompleted() {
        let b1 = this.blocks[0],
            b2 = null;
        let b3 = b1;
        let x = 0;

        for (const i in this.blocks) {
            b1 = this.blocks[i];
            x = i % this.numX;
            if (b2) {
                if (x === 0) {
                    if (!(b1.y - b3.y === G_TILESIZE && b1.x - b3.x === 0))
                        return false;
                    b3 = b1;
                } else {
                    if (!(b1.x - b2.x === G_TILESIZE && b1.y - b2.y === 0))
                        return false;
                }
            }
            b2 = b1;
        }
        return true;
    }

    Completed() {
        console.warn('BLOCKAREA - COMPLETED.');
        for (const i in this.blocks) {
            const block = this.blocks[i];
            if (!block.playerName) continue;

            if (this.players.hasOwnProperty(block.playerName))
                this.players[block.playerName]++;
            else {
                this.players[block.playerName] = 1;
            }
        }
    }

    onComplete(callback) {
        this.complete_callback = callback;
    }

    update() {
        if (this.isCompleted()) {
            this.Completed();
            if (this.complete_callback && Object.keys(this.players).length > 0)
                this.complete_callback(this);
            for (const i in this.blocks) {
                const block = this.blocks[i];
                this.map.entities.removeEntity(block);
                this.map.entities.sendBroadcast(block.despawn());
            }
        }
    }
}

export default BlockArea;
