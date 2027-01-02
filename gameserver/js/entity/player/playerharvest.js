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

import Messages from '../../net/message.js';
import Utils from '../../../shared/server/serverutils.js';
import { GameTypes, ItemTypes } from '../../core/common.js';
import Item from '../item.js';
import ItemRoom from '../../items/itemroom.js';
import { PlayerEvent } from '../../world/taskhandler.js';
import Scheduler from '../../core/scheduler.js';

class PlayerHarvest {
    constructor(player) {
        this.player = player;
    }

    _harvest(x, y, callback, duration, weaponType) {
        const p = this.player;

        const valid = this._checkHarvest(x, y, weaponType);
        if (!valid) {
            this._abortHarvest(x, y);
            return;
        }

        const px = p.x,
            py = p.y;
        const startMap = p.map;
        // The weapon the player has equipped, for logging or mining XP.
        // (`weaponType` is the one the node requires, checked above and again
        // when the harvest completes.)
        const type = p.items.getWeaponType();

        p.isHarvesting = true;
        // Where the harvest is (for cancel()'s stop message) and where the
        // player stood when it started (a move off it cancels).
        p.harvestTarget = [x, y];
        p.harvestStartPos = [px, py];

        let exp = p.stats.exp.logging;
        if (type === 'hammer') exp = p.stats.exp.mining;

        const durationMod = Utils.clamp(
            0.1,
            1,
            1 - GameTypes.getSkillLevel(exp) / 20
        );
        duration = ~~(duration * durationMod);
        Scheduler.cancel(p.harvestTimeout);
        p.harvestTimeout = Scheduler.schedule(() => {
            let complete = true;

            if (!p.isHarvesting) complete = false;
            // This harvest is over either way.
            p.isHarvesting = false;
            p.harvestTimeout = null;
            p.harvestTarget = null;
            p.harvestStartPos = null;

            if (!(p.x === px && p.y === py)) complete = false;

            if (p.isDead || p.map !== startMap) complete = false;

            if (!p.items.hasWeaponType(weaponType)) complete = false;

            if (!complete) {
                this._abortHarvest(x, y);
                return;
            }

            if (callback) callback(p);

            p.map.entities.sendNeighbours(p, new Messages.Harvest(p, 2, x, y));
        }, duration);

        p.map.entities.sendNeighbours(p, new Messages.Harvest(p, 1, x, y), p);
        p.sendPlayer(new Messages.Harvest(p, 1, x, y, duration));
    }

    _checkHarvest(x, y, weaponType) {
        const p = this.player;
        if (!p.isNextTooPosition(x, y)) return false;

        if (!p.items.hasWeaponType(weaponType)) return false;

        return true;
    }

    onHarvestEntity(entity) {
        const p = this.player;

        // Guard against re-triggering an entity that's already been
        // harvested/opened and is just waiting on its area to respawn it --
        // die() doesn't remove it from the map, so it's still reachable via
        // getEntityById in that window. Without this, spamming CW_USE_NODE
        // on the same id let a player pull multiple drops out of one
        // chest/node before it visually respawned.
        if (entity.isDead) {
            this._abortHarvest(entity.x, entity.y);
            return;
        }

        const type = entity.weaponType;
        const x = entity.x,
            y = entity.y;

        if (!p.items.hasWeaponType(type)) {
            p.sendPlayer(
                new Messages.Notify('CHAT', 'HARVEST_WRONG_TYPE', type)
            );
            // Their client has already started it (and may have swapped weapons
            // for it): this stops it, as for a tile (onHarvest() below).
            this._abortHarvest(x, y);
            return;
        }

        // Chest nodes (Node.CHEST_KIND) open quickly; everything else takes
        // longer the higher its level.
        const duration =
            entity.harvestDuration !== undefined
                ? entity.harvestDuration
                : 5000 + entity.level * 1000;
        this._harvest(
            x,
            y,
            function (p) {
                // SECURITY: checked again now, as two players may have started
                // on the same node: only the first to finish gets the drop.
                if (entity.isDead) {
                    p.harvest._abortHarvest(x, y);
                    return;
                }
                p.world.taskHandler.processEvent(
                    p,
                    PlayerEvent(GameTypes.EventType.USE_NODE, entity, 1)
                );

                if (type === 'hammer') p.stats.exp.mining += 10;
                else if (type === 'axe') p.stats.exp.logging += 10;

                // Re-roll the drop table right before it's consumed -- matters
                // most for chests, whose setDrops() is randomized by level.
                entity.setDrops(p);
                entity.die();
                const item = p.world.loot.getDrop(entity);
                if (item && item instanceof Item) {
                    item.x = x;
                    item.y = y;
                    p.world.loot.handleItemDespawn(item);
                }
                return;
            },
            duration,
            type
        );
    }

    // The player moved or attacked: stop the harvest now, rather than see where
    // they are when its timer runs out. Also drops a harvest queued while the
    // player was walking to it. Nearby players get the stop (WC_HARVEST action
    // 2); the player's own client stopped its harvest itself, and a stop sent
    // to it would also halt the movement it just started.
    cancel() {
        const p = this.player;
        p.harvestQueue = null;
        if (!p.isHarvesting) return;

        Scheduler.cancel(p.harvestTimeout);
        p.harvestTimeout = null;
        p.isHarvesting = false;

        const target = p.harvestTarget;
        p.harvestTarget = null;
        p.harvestStartPos = null;
        if (target && p.map)
            p.map.entities.sendNeighbours(
                p,
                new Messages.Harvest(p, 2, target[0], target[1]),
                p
            );
    }

    // Moved to (x, y): cancel the harvest when that's off the spot it was
    // started from.
    cancelIfMovedFrom(x, y) {
        const p = this.player;
        const start = p.harvestStartPos;
        if (p.isHarvesting && start && (start[0] !== x || start[1] !== y))
            this.cancel();
    }

    _abortHarvest(x, y) {
        const p = this.player;
        p.map.entities.sendNeighbours(p, new Messages.Harvest(p, 2, x, y));
        p.sendPlayer(new Messages.Notify('CHAT', 'HARVEST_INVALID'));
    }

    onHarvest(x, y) {
        const p = this.player;
        const gp = Utils.getGridPosition(x, y);

        const time = p.map.entities.harvest[gp.gx + '_' + gp.gy];

        let res = true;
        const type = p.items.getWeaponType();
        const tool = p.map.getHarvestTileType(gp);
        if (type !== tool || !tool) {
            if (tool) p.sendPlayer(new Messages.Notify('CHAT', 'HARVEST_WRONG_TYPE', tool));
            res = false;
        }

        if (res && time && Date.now() - time < 60000) {
            res = false;
        }

        if (!res) {
            this._abortHarvest(x, y);
            return;
        }

        const duration = 6000;
        this._harvest(
            x,
            y,
            function (p) {
                // SECURITY: the tile's 60s cooldown is checked again now, as
                // several players may have started on the same tile.
                const last = p.map.entities.harvest[gp.gx + '_' + gp.gy];
                if (last && Date.now() - last < 60000) {
                    p.harvest._abortHarvest(x, y);
                    return;
                }
                p.world.taskHandler.processEvent(
                    p,
                    PlayerEvent(GameTypes.EventType.HARVEST, p, 1)
                );
                // SECURITY: `type` is the weapon the harvest started with, not
                // the one equipped now -- see below.
                if (type === 'axe') p.stats.exp.logging += 10;
                p.map.entities.harvest[gp.gx + '_' + gp.gy] = Date.now();
                // Only "axe" has an item: mapqueries.js's isHarvestTile() has no
                // tiles for a "hammer", so none gets here (mining goes
                // through nodes, onHarvestEntity() above). Whoever adds
                // minable tiles must give them an item kind here.
                let kind;
                if (type === 'axe') kind = 320;
                if (kind === undefined) return;
                const item = new ItemRoom([kind, 1, null, null]);
                // Also with every slot taken: it may fit on a stack. If it
                // doesn't, putItem() tells the player the bag is full.
                if (p.items.inventory.putItem(item) === -1) return;
                const data = ItemTypes.getData(item.itemKind);
                p.sendPlayer(
                    new Messages.Notify('CHAT', 'HARVEST_ADDED', data.name)
                );
            },
            duration,
            // SECURITY: the weapon type the harvest started with must still be
            // the one equipped when it completes: another harvest weapon,
            // swapped in meanwhile, has no item to give here.
            type
        );
    }
}

export default PlayerHarvest;
