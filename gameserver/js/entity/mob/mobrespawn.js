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

import Messages from '../../message.js';
import MobArea from '../../area/mobarea.js';
import ItemData from '../../data/itemdata.js';
import ItemLootData from '../../data/itemlootdata.js';
import { ItemTypes } from '../../common.js';
import { mobState, G_DEBUG, G_TILESIZE } from '../../constants.js';
import Utils from '../../utils.js';

// Starter gear (equipment needing a level below STARTER_GEAR_MAX_LEVEL, e.g.
// the Cloth Cap and Squire's Sword the Intro quests give out) drops from mobs
// close to the item's own level instead of by the general rule in
// setDrops(), so players who skip those quests can still find it: chance
// STARTER_GEAR_DROP out of 1000 per piece from mobs between the item's level
// minus STARTER_GEAR_BELOW and plus STARTER_GEAR_ABOVE, and none from
// stronger mobs, whose players have outgrown it.
const STARTER_GEAR_MAX_LEVEL = 10;
const STARTER_GEAR_DROP = 8;
const STARTER_GEAR_BELOW = 2;
const STARTER_GEAR_ABOVE = 3;

// Split out of entity/mob.js -- everything to do with a mob's spawn/death/
// respawn lifecycle (boss scaling, loot-table + drop-table setup, going
// dead -> queued for respawn -> back on the map, and "returning to spawn"
// after losing aggro) was the largest self-contained cluster directly on
// the Mob class body, including the extensive RETURNING-DEBUG logging used
// to chase the "mob permanently stuck/unattackable" bug. Same
// constructor(entity) convention as the other entity/components/*.js
// files. Reaches into the aggro and AI-state clusters (forgetEveryone,
// setAiState) through entity.X(...) (Mob's own thin delegates), same as
// any other cross-component call in this codebase.
class MobRespawn {
    constructor(entity) {
        this.entity = entity;
    }

    createBoss(multi) {
        const entity = this.entity;
        entity.creatureMulti = multi;
        entity.stats.hp *= multi;
        entity.stats.hpMax *= multi;
        entity.spawnDelay *= multi;
        entity.resetHp();

        for (const kind in entity.drops) {
            if (ItemTypes.isEquipment(kind)) entity.drops[kind] *= multi;
        }
    }

    execRespawn() {
        const entity = this.entity;
        if (entity.respawnCallback) {
            entity.respawnCallback();
        }
        //this.respawn();
    }

    handleRespawn() {
        const entity = this.entity;
        entity.respawnTime = Date.now();
        entity.mobAI.mobsToRespawn.push(entity);
    }

    onRespawn(callback) {
        this.entity.respawnCallback = callback;
    }

    respawn() {
        const entity = this.entity;
        if (entity.area && entity.area instanceof MobArea) {
            // PERF: see the PERF comment on Area#getNearbyEntities()
            // (area.js) -- narrows spaceEntityRandomApart()'s overlap-check
            // scope down to entities actually near this mob's own spawn
            // area instead of the full map-entities default. Respawn fires
            // for every dead mob across every mob area, continuously during
            // active combat/farming (~875 mobs across 51 areas on this
            // server -- see G_SPATIAL_SIZE in constants.js), so this is a
            // hot enough path for the O(all map entities) default to matter.
            const pos = entity.map.entities.spaceEntityRandomApart(
                3,
                entity.area._getRandomPositionInsideArea.bind(
                    entity.area,
                    100
                ),
                entity.area.getNearbyEntities(3)
            );
            // PERF: fires on every mob respawn across every mob area on the
            // map -- respawn volume during active farming/combat isn't
            // negligible (this server targets ~875 mobs across 51 areas, see
            // G_SPATIAL_SIZE in main.js). JSON.stringify + unconditional
            // console.warn on that path is pure diagnostic cost; gate it.
            if (G_DEBUG)
                console.warn(
                    'mob, handleRespawn - id:' +
                        entity.id +
                        ', pos.x:' +
                        (pos && pos.x) +
                        ', pos.y:' +
                        (pos && pos.y)
                );
            if (pos) {
                entity.setPosition(pos.x, pos.y);
            }
        } else if (entity.fixedSpawn) {
            // ADMIN: mobs placed with /spawn (map/mapentitystore.js) have no
            // MobArea; put them back on the exact spot they were placed
            // rather than wherever they happened to die.
            entity.setPosition(entity.fixedSpawn.x, entity.fixedSpawn.y);
            if (entity.fixedSpawn.orientation)
                entity.orientation = entity.fixedSpawn.orientation;
        }
        entity.spawnX = entity.x;
        entity.spawnY = entity.y;
        entity.isDead = false;
        entity.droppedItem = false;
        entity.invincible = false;
        entity.resetBehaviour();
        // NOTE: this used to be the only cleanup for any SkillEffect still
        // active on the mob at respawn time -- a raw array reset, with none
        // of the per-effect stopIntervalTicking()/handler.removeSkillEffect()
        // cleanup that effecthandler/skilleffect.js's endEffects() does. In
        // practice this is already safe: respawn() only ever runs after
        // Character.die() -> this.endEffects() (character.js) has already
        // run and cleared this same array via the SkillEffect's own
        // endEffects() (now fixed to properly clean up per-effect instead of
        // wiping every effect on every target -- see skilleffect.js). Left
        // as a plain reset here rather than removed, since it's a harmless
        // no-op safety net if that invariant is ever violated (e.g. a future
        // respawn path that doesn't go through die() first).
        entity.activeEffects = [];
        entity.map.entities.sendNeighbours(entity, new Messages.Spawn(entity));
    }

    resetBehaviour() {
        const entity = this.entity;
        entity.disengage();
        entity.forceStop();
        entity.forgetEveryone();
        entity.setAiState(mobState.IDLE);
        entity.freeze = false;
    }

    resetPosition() {
        const entity = this.entity;
        entity.setPosition(entity.spawnX, entity.spawnY);
        //var msg = new Messages.Move(this, this.orientation, false, this.x, this.y);
        //this.map.entities.sendNeighbours(this, msg);
    }

    returnToSpawn() {
        const entity = this.entity;
        //var self = this;

        if (entity.aiState === mobState.RETURNING) return;

        entity.forceStop();
        entity.setAiState(mobState.RETURNING);

        if (entity.hasTarget()) entity.clearTarget();
        entity.forgetEveryone();
        entity.invincible = true;
        entity.freeze = false;
        // TEMP-DEBUG: tracking the "mob permanently stuck/unattackable" bug
        // report -- grep server logs for "RETURNING-DEBUG" to see the full
        // lifecycle of every RETURNING transition. Remove once root-caused.
        // PERF: returnToSpawn() fires routinely under real combat load
        // (every kill, retreat, or line-of-sight loss with an aggro'd mob),
        // so these were left unconditional even though they're the same
        // per-event debug logging the rest of the codebase gates behind
        // G_DEBUG. The no-path fallback also paid for a throw/catch purely
        // to capture a stack trace on a path that isn't an actual error.
        if (G_DEBUG)
            console.info(
                'RETURNING-DEBUG enter id=' +
                    entity.id +
                    ' x=' +
                    entity.x +
                    ' y=' +
                    entity.y +
                    ' spawnX=' +
                    entity.spawnX +
                    ' spawnY=' +
                    entity.spawnY
            );
        if (entity.x === entity.spawnX && entity.y === entity.spawnY) {
            if (G_DEBUG)
                console.info(
                    'RETURNING-DEBUG already-at-spawn id=' + entity.id
                );
            entity.returnedToSpawn();
            return;
        }
        // Home tile taken (someone standing there, or heading there): go to the
        // nearest free tile within 2 tiles of it inside the mob's area instead,
        // and make that the new home, as a roam does.
        if (entity.isSpotTaken(entity.spawnX, entity.spawnY)) {
            const spot = entity.getClosestSpot(
                { x: entity.spawnX, y: entity.spawnY },
                1,
                2
            );
            if (spot) {
                const ts = G_TILESIZE;
                const sx = ~~(spot.x / ts) * ts + (ts >> 1);
                const sy = ~~(spot.y / ts) * ts + (ts >> 1);
                if (
                    (!entity.area || entity.area.contains(sx, sy, 0)) &&
                    !entity.map.isColliding(sx, sy)
                ) {
                    entity.spawnX = sx;
                    entity.spawnY = sy;
                }
            }
            if (entity.x === entity.spawnX && entity.y === entity.spawnY) {
                entity.returnedToSpawn();
                return;
            }
        }
        entity.go(entity.spawnX, entity.spawnY);
        //this.returningToSpawn = true;
        //console.info("returnToSpawn - Path: "+JSON.stringify(this.path))
        //console.info("returnToSpawn - mob.id: "+this.id);
        if (G_DEBUG)
            console.info(
                'RETURNING-DEBUG path-requested id=' +
                    entity.id +
                    ' pathLen=' +
                    (entity.path ? entity.path.length : 0)
            );
        if (!entity.path || entity.path.length === 0) {
            if (G_DEBUG) {
                // PERF/FIX: consolidated into Utils.captureStack()
                // (utils.js) -- the throw/catch was unnecessary; `new
                // Error().stack` alone gives the same trace.
                console.error(Utils.captureStack());
                console.info(
                    'RETURNING-DEBUG no-path-fallback id=' + entity.id
                );
            }
            entity.returnedToSpawn();
        }
        //this.setAiState(mobState.RETURNING);
    }

    returnedToSpawn() {
        const entity = this.entity;
        // TEMP-DEBUG: pairs with the "RETURNING-DEBUG enter" log in
        // returnToSpawn() -- every "enter" should be followed by an "exit"
        // shortly after. A mob id that shows "enter" but never "exit" is the
        // stuck-mob bug caught in the act.
        // PERF: fires on every mob that returns to spawn -- a routine, high
        // frequency event under real combat load. Gated behind G_DEBUG like
        // the rest of this per-event debug logging.
        if (G_DEBUG) {
            console.info('mob.returnedToSpawn');
            //console.warn("mob.returnedToSpawn: mob id "+this.id+", actual delay:"+(Date.now()-this.startReturn));
            console.info(
                'st - id=' +
                    entity.id +
                    ',x=' +
                    entity.spawnX +
                    ',y=' +
                    entity.spawnY
            );
            console.info(
                'RETURNING-DEBUG exit id=' +
                    entity.id +
                    ' aiState=' +
                    entity.aiState +
                    ' x=' +
                    entity.x +
                    ' y=' +
                    entity.y
            );
        }
        // FIX (frozen, unattackable mobs): when the walk home is aborted or can't be pathed
        // (returnToSpawn()'s no-path fallback, onAbortPathing), the mob is still somewhere
        // short of its spawn here, and resetPosition() just snapped it there on the server
        // without telling anyone. Clients kept drawing it where it stopped: it stood still,
        // and every attack on it was dropped server-side as "not close enough" because the
        // real mob was back at its spawn. Tell the neighbours where it actually is now
        // (state 2 = stop at x,y; both clients snap the mob to that spot).
        const moved = !(entity.x === entity.spawnX && entity.y === entity.spawnY);
        entity.resetHp();
        entity.resetPosition();
        entity.resetBehaviour();
        entity.invincible = false;
        if (moved && entity.map) {
            entity.map.entities.sendNeighbours(
                entity,
                new Messages.Move(entity, entity.orientation, 2, entity.x, entity.y)
            );
        }
    }

    setItemLoot() {
        const entity = this.entity;
        entity.loot = {};
        entity.lootTotal = 0;
        for (const lootId in ItemLootData.ItemLoot) {
            const loot = ItemLootData.ItemLoot[lootId];
            //console.info(JSON.stringify(loot));
            // FIX: `1000 / loot.rarity * loot.rarity` algebraically cancels to a
            // flat 1000 for any rarity value, so every loot entry got the exact
            // same drop weight -- rarity had zero effect on odds. Dropping the
            // stray `* loot.rarity` restores rarity as an actual divisor: higher
            // rarity now yields a lower chance, as the field name implies.
            const chance = ~~(1000 / loot.rarity);
            // FIX: `entity.lootTotal += entity.loot[lootId]` used to run
            // unconditionally, even when chance <= 0 left entity.loot[lootId]
            // unassigned (undefined). `lootTotal += undefined` turns
            // lootTotal into NaN, which then poisons every subsequent += in
            // this loop -- and since this loops over the *global*
            // ItemLootData.ItemLoot table on every single mob's
            // setItemLoot() call, a single loot entry anywhere with
            // rarity > 1000 would silently zero out lootTotal (the final
            // `~~NaN` below truncates to 0) for every mob in the game. Only
            // accumulate when a chance was actually assigned.
            if (chance > 0) {
                entity.loot[lootId] = chance;
                entity.lootTotal += chance;
            }
        }
        //this.lootTotal *= ((200 - this.level)/50);
        entity.lootTotal = ~~entity.lootTotal;
    }

    setDrops() {
        const entity = this.entity;
        const dropLevel = Math.ceil(entity.level / 10) * 10;
        //console.info("dropLevel="+dropLevel);
        for (const kind in ItemData.Kinds) {
            const item = ItemData.Kinds[kind];
            if (!item || item.legacy === 1) continue;

            const diff = item.level - entity.level;
            if (
                ItemTypes.isEquipment(kind) &&
                item.level < STARTER_GEAR_MAX_LEVEL
            ) {
                if (diff <= STARTER_GEAR_BELOW && diff >= -STARTER_GEAR_ABOVE)
                    entity.drops[kind] = STARTER_GEAR_DROP;
            } else if (ItemTypes.isEquipment(kind)) {
                if (diff >= 0 && diff < 5) entity.drops[kind] = 1;
                if (diff >= -5 && diff < 0) entity.drops[kind] = 2;
                if (diff >= -10 && diff < -5) entity.drops[kind] = 5;
            }
        }

        if (entity.level >= 15 && entity.level < 25) entity.drops[310] = 250;
        if (entity.level >= 25 && entity.level < 35) entity.drops[311] = 250;
        if (entity.level >= 35 && entity.level < 45) entity.drops[312] = 250;
        if (entity.level >= 45) entity.drops[313] = 250;

        // Potions.
        if (entity.level < 20) entity.drops[34] = 250;
        else entity.drops[36] = 250;

        // Area drop bonus (map mobarea "bonusDrop" property, default 1).
        // Each weight is a chance out of 1000, so x2 doubles every item's
        // chance. Once the total passes 1000 the mob always drops
        // something, and the most common items lose out first --
        // LootManager._pickWeighted checks the rarest drops first.
        const bonus = entity.bonusDrop || 1;
        if (bonus !== 1) {
            for (const kind in entity.drops) {
                entity.drops[kind] = Math.round(entity.drops[kind] * bonus);
            }
        }
    }
}

export default MobRespawn;
