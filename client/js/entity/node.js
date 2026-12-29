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
import { NodeData } from '../data/entitykinddata.js';
import Types from '../../shared/js/gametypes.js';
import Utils from '../utils.js';

export default class Node extends Entity {
    constructor(id, map, kind) {
        super(id, Types.EntityTypes.NODE, map, kind);
        this.level = 0;
        this.stats = {};
        this.idleSpeed = 150 + Utils.random(150);
    }

    die() {
        if (this.death_callback) this.death_callback();
    }

    onDeath(callback) {
        this.death_callback = callback;
    }

    // Each kind of node has its own sprite (shared/data/nodes.json), played
    // with its idle_down animation.
    getSpriteName() {
        return NodeData.getSpriteName(this.kind);
    }

    // Use the name asked for, not this.name: that is the node's label (e.g. "node2"), not an
    // animation. Only a dying node differs.
    getAnimationByName(name) {
        if (this.isDying) return super.getAnimationByName('death');

        return super.getAnimationByName(name);
    }
}

// Reserved Node "kind" that identifies a chest. Must match the server's
// Node.CHEST_KIND (gameserver/js/entity/node.js) since it's transmitted
// as-is over the wire (the `kind` field of every spawn message).
Node.CHEST_KIND = 99;
