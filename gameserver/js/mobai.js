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

import Messages from './message.js';
import _ from 'underscore';
import Utils from './utils.js';
import Formulas from './formulas.js';
import { mobState, G_TILESIZE, G_DEBUG } from './constants.js';

class MobAI {
    constructor(ws, map) {
        this.world = this.server = this.worldServer = ws;
        this.map = map;
        //this.mobsMoving = 0;
        this.mobsToRespawn = [];
    }

    checkHitAggro(mob, sEntity) {
        if (mob.isStunned || mob.isAttacking()) return;

        if (mob.aiState !== mobState.IDLE) return;

        if (mob.hasTarget()) return;

        if (mob.isAttackedBy(sEntity)) this.aggroPlayer(mob, sEntity);
        return;
    }

    checkAggro(mob) {
        //console.info("mobai.checkAggro");

        // Cache frequently accessed properties
        const now = Date.now();
        if (now - mob.lastAggroCheck < 1000) return;
        mob.lastAggroCheck = now;

        if (mob.isStunned || mob.isAttacking() || !mob.isAggressive) {
            //console.info("isDead isStunned isAttacking not isAggresive");
            return;
        }

        if (mob.aiState !== mobState.IDLE) {
            //console.info("not idle");
            return;
        }

        if (mob.hasTarget()) {
            //console.info("hasTarget");
            //this.aggroPlayer(mob, player);
            return;
        }

        //console.info("getPlayerArround.")
        if (!mob.canMoveAI()) return;

        const players = this.map.entities.getPlayerAround(mob, mob.aggroRange);
        //console.info("players length: "+players.length);
        const level = mob.level * 2;
        for (const player of players) {
            //console.info("player.name: "+player.name);

            if (player.isDead) {
                //console.info("player isDead or freeze.")
                continue;
            }

            // ADMIN: admins never draw aggro.
            if (player.isAdmin) continue;

            if (level >= player.level) {
                //console.info("aggroPlayer.")
                mob.aggroPlayer(player);
            }
        }
    }

    checkHit(mob) {
        //var self = this;

        if (mob.aiState !== mobState.ATTACKING) return;

        if (mob.isStunned || !mob.target || mob.freeze) return;

        if (!mob.canReach(mob.target)) {
            mob.setAiState(mobState.CHASING);
            return;
        }

        // Standing on top of its target, or of another character (two mobs on one
        // tile attacking the same player): step out to a free spot next to the
        // target, then carry on attacking (CHASING -> checkChase() puts it back to
        // ATTACKING once it's in range). follow() -> getClosestSpot() skips spots
        // taken by other characters; with none free it stays put and attacks.
        // Throttled by the same move cooldown as chasing, so it isn't checked
        // every tick.
        if (!mob.isMovingPath() && mob.canMoveAI()) {
            const around = mob.map.entities.getCharactersAround(mob, 1);
            if (mob.isOverlapping(around)) {
                mob.setMoveAI(Utils.randomRangeInt(25, 50));
                mob.forceStop();
                mob.follow(this.predictedTile(mob.target));
                if (mob.path) {
                    mob.setAiState(mobState.CHASING);
                    return;
                }
            }
        }

        //console.info("mob.target: "+mob.target.id);
        //console.info("mob.canAttack: "+ mob.canAttack(time));
        //console.info("mob.canReach: "+mob.isAdjacentNonDiagonal(mob.target));

        if (mob.canAttack()) {
            // PERF: fires on every mob attack tick -- gated behind G_DEBUG.
            if (G_DEBUG) console.info('mob - Is Attacking');

            this.handleHurt(mob);
        }
    }

    update() {
        const now = Date.now();

        // Loop from the end to the beginning
        for (let i = this.mobsToRespawn.length - 1; i >= 0; i--) {
            const mob = this.mobsToRespawn[i];
            if (now - mob.respawnTime >= mob.spawnDelay) {
                mob.execRespawn();
                this.mobsToRespawn.splice(i, 1);
            }
        }

        const mobs = this.map.entities.mobs.values();
        for (const mob of mobs) {
            if (mob.isDead || mob.freeze) continue;

            // NOTE: this was `return` instead of `continue`. Since this is inside
            // a `for (const mob of mobs)` loop over every mob on the map, hitting
            // a single RETURNING mob used to abort AI processing for the rest of
            // the mobs on the map for that tick entirely, instead of just skipping
            // that one mob.
            if (mob.aiState === mobState.RETURNING) continue;

            if (mob.canAggro()) this.checkAggro(mob);
            if (mob.hasTarget()) {
                this.checkChase(mob);
                this.checkHit(mob);
            }
        }
    }

    checkChase(mob) {
        //var self = this;
        //console.info("mobAI - checkChase.");
        const target = mob.target;
        //console.info("##### New mob can move! ######");
        if (mob.aiState === mobState.RETURNING) return;

        if (mob.freeze) {
            //console.info(mob.id+" mob freeze.");
            return;
        }

        if (target.isDead) {
            mob.returnToSpawn();
            //console.info(mob.id+" mob target is dead.");
            return;
        }

        if (mob.aiState === mobState.IDLE) {
            //console.info(mob.id+" mob is set to aggro.");
            mob.setAiState(mobState.AGGRO);
        }

        //console.info("mobAI - checkChase.");
        if (!(
            mob.aiState === mobState.AGGRO || mob.aiState === mobState.CHASING
        )) {
            //console.info(mob.id+" mob is NOT aggro.");
            return;
        }

        if (!mob.canReach(target)) {
            //console.info(mob.id+" not within range");
            if (mob.isMovingPath()) {
                //console.info(mob.id+" isMovingpath.");
                return;
            }

            if (mob.isMoving() && target.isMoving()) {
                // PERF: checkChase runs per-tick for every chasing mob -- gated
                // behind G_DEBUG.
                if (G_DEBUG)
                    console.info(
                        mob.id + ' monster and target is moving so abort.'
                    );
                return;
            }

            if (mob.canMoveAI()) {
                if (this.checkReturn(mob)) return;

                // FIX: this "target hasn't moved since our last attempt, don't
                // waste a pathfind" shortcut used to sit above, before the
                // mob.canMoveAI() check, and returned unconditionally -- forever,
                // on every future tick, once ptx/pty locked onto a stationary
                // target the mob couldn't reach. That permanently skipped
                // checkReturn() (just above) too, since checkReturn() was only
                // ever reached past this shortcut. A mob that finished chasing to
                // a spot but still couldn't quite reach its target (e.g. blocked
                // by terrain, or the target stopped just out of range) would sit
                // there forever: not attacking, not re-pathing, not giving up and
                // returning to spawn. mobState.STUCK exists in main.js and
                // checkReturn() below already has a branch for it, but nothing
                // ever set it -- this shortcut is what needed to feed
                // checkReturn(), not a separate state. Moving it here (inside the
                // same canMoveAI() cooldown gate as the expensive path below, and
                // after checkReturn() gets its shot) keeps the "don't re-pathfind
                // against an unchanged target" optimization while guaranteeing
                // checkReturn()'s distance-based give-up check keeps running on
                // that same cadence instead of being permanently bypassed.
                // Follow where the target is about to be, not where it is: its
                // predicted tile (next tile while moving, else its own tile).
                const dest = this.predictedTile(target);
                if (
                    !target.isMoving() &&
                    mob.ptx === dest.x &&
                    mob.pty === dest.y
                ) {
                    //console.info(mob.id+" path same as before and expensive.");
                    mob.setMoveAI(Utils.randomRangeInt(25, 50));
                    return;
                }

                mob.setMoveAI(Utils.randomRangeInt(25, 50));
                mob.ptx = dest.x;
                mob.pty = dest.y;

                const spot = mob.followAttack(dest);
                if (mob.path) {
                    mob.setAiState(mobState.CHASING);
                    return;
                }
                // FIX (mobs giving up for no reason): no path doesn't always mean the
                // target is out of reach. Either every spot next to it is taken (other
                // mobs, blocked tiles) or the best spot is where this mob already
                // stands (a moving target's next tile - findPath() returns nothing for
                // a zero-length trip). Both used to send the mob home, invincible.
                // Wait and try again on the next move tick instead; checkReturn()
                // still sends it home if the target gets too far away.
                if (!spot || (spot.x === mob.x && spot.y === mob.y)) {
                    mob.ptx = mob.pty = null;   // retry even if the target doesn't move
                    mob.setAiState(mobState.CHASING);
                    return;
                }
                mob.returnToSpawn();
                return;
            }
        } else {
            if (!mob.isMovingPath()) {
                const entities = mob.map.entities.getCharactersAround(mob, 1);
                if (mob.isOverlapping(entities)) {
                    mob.forceStop();
                    mob.follow(this.predictedTile(mob.target));
                    if (mob.path) return;
                }

                mob.forceStop();
                if (G_DEBUG) console.info(mob.id + ' within range');
                mob.setAiState(mobState.ATTACKING);
            }
        }
    }

    // Where to aim for the target: while it is moving, its predicted tile as {x, y}
    // (EntityMoving.predictTile()); otherwise (standing still, or no predictTile())
    // its actual position.
    // FIX (mobs can't path to an off-centre player): a target standing still used
    // to return its raw pixel position, so a player a few pixels off its tile
    // centre gave off-centre spots around it (getSpotsAround() adds exactly one
    // tile). isColliding() treats a position as a box +-0.49 tiles wide, so an
    // off-centre spot overlaps two tiles and was rejected whenever the far one
    // was blocked - near walls and in corridors often every spot was, and the mob
    // never got a path. Mobs work in tiles instead: aim at the centre of the
    // target's tile (predictTile() already does this, for the next tile while
    // moving and the current one when standing still), so every spot is the
    // centre of a neighbouring tile and is standable whenever that tile is free.
    // Mob.canReach()/isOverlappingEntity() (entity/mob/mob.js) are tile-based to
    // match.
    predictedTile(target) {
        if (typeof target.predictTile === 'function') {
            const p = target.predictTile();
            return { x: p[0], y: p[1] };
        }
        return Utils.fixGridPosition(G_TILESIZE, target.x, target.y);
    }

    handleHurt(mob) {
        // 9

        if (!mob || !mob.target || mob.freeze) return;

        if (mob.target.isInvincible) {
            return;
        }

        // PERF: handleHurt runs on every mob attack landed -- these
        // console.info calls used to fire unconditionally, so they're gated
        // behind G_DEBUG.
        if (G_DEBUG) console.info('handleHurt.');

        if (mob.target.stats.hp > 0) {
            mob.lookAtEntity(mob.target);

            if (G_DEBUG) console.info('handleHurt - mob');
            let dmg = Formulas.dmg(mob, mob.target);
            const canCrit = Formulas.crit(mob, mob.target);
            mob.criticalHit = false;
            if (canCrit) {
                dmg *= 2;
                mob.criticalHit = true;
            }

            if (G_DEBUG) console.info('handleHurt');
            this.server.handleDamage(mob.target, mob, -dmg, mob.criticalHit);
            if (!mob.target) {
                mob.returnToSpawn();
            }
        }
    }

    checkReturn(entity) {
        if (
            entity.aiState !== mobState.CHASING &&
            entity.aiState !== mobState.STUCK &&
            entity.aiState !== mobState.ROAMING
        ) {
            return false;
        }

        const et = entity.target;
        if (et && et.isDead) {
            entity.returnToSpawn();
            return true;
        }

        if (
            entity.distanceToPos(entity.spawnX, entity.spawnY) >=
                16 * G_TILESIZE ||
            (et && entity.distanceToPos(et.x, et.y) >= 12 * G_TILESIZE)
        ) {
            if (G_DEBUG) console.info('RETURN TO SPAWN!');
            entity.returnToSpawn();
            return true;
        }
        return false;
    }

    Roaming(player) {
        //var self = this;
        const maxDistance = 6;

        const mobs = this.map.entities.getMobsAround(player, 32);
        for (const mob of mobs) {
            if (!mob) continue;

            const rand = Utils.randomInt(10) === 0;
            if (!rand) continue;

            //console.info("Roaming playerCount="+playerCount);
            if (mob.canRoam()) {
                const area = mob.area;
                // NOTE: every mob is spawned through a MobArea, which sets
                // mob.area synchronously right after creation (see
                // mobarea.js spawnMobs() -> addToArea()), so in practice a
                // roaming mob always has one. Guarding here anyway rather
                // than assuming it: without this, a mob with no area would
                // throw trying to bind area._getRandomPositionForEntity
                // below, and that exception would propagate out of this
                // shared per-tick loop and skip every other mob still left
                // to process this tick, not just this one.
                if (!area) continue;

                const dist = Utils.randomInt(maxDistance) * G_TILESIZE;
                // FIX/NOTE: area._getRandomPositionForEntity (inherited
                // from Area, see area.js) rejects any candidate position
                // that fails `this.contains(...)`, retrying (up to its own
                // threshold) until it finds one inside the bounds -- bound
                // to `area` here, so every candidate is checked against
                // *this mob's own* area, guaranteeing the roam
                // destination stays within it. Returns null if no valid
                // in-area, non-colliding spot is found, which the
                // `if (!pos) continue;` below already treats as "don't
                // roam this tick" rather than falling back to an
                // out-of-area position.
                // FIX (mobs roaming onto an occupied spot): this used
                // spaceEntityRandomApart(2, ..., mobs), which had three holes:
                //  - it only checked `mobs`, so players, NPCs, nodes, chests and
                //    blocks were never treated as occupying a tile;
                //  - it checked where other mobs *are*, not where they are
                //    *going* -- two mobs roaming in the same tick (or one already
                //    mid-roam) could pick the same destination;
                //  - when all its retries failed it returned the last (occupied)
                //    candidate anyway instead of null.
                // _isRoamSpotFree() checks every nearby entity at both its current
                // tile and its path destination, and we give up for this tick if
                // no free spot turns up.
                // Who is *standing* near the spot: it is under maxDistance tiles
                // from this mob, plus 1 tile of spacing. Destinations are
                // checked through claimed tiles, which don't need a search.
                const nearby = this.map.entities.getEntitiesAround(
                    mob,
                    maxDistance + 1
                );
                let pos = null;
                for (let tries = 0; tries < 10 && !pos; tries++) {
                    const cand = area._getRandomPositionForEntity(mob, dist, 20);
                    if (cand && this._isRoamSpotFree(mob, cand, nearby))
                        pos = cand;
                }
                if (!pos) continue;

                if (!(pos.x === mob.x && pos.y === mob.y)) {
                    mob.goRoam(pos);
                }
            }
        }
    }

    // True when no other live entity stands on, or has claimed as its
    // destination, a tile within `spacing` tiles of pos.
    _isRoamSpotFree(mob, pos, entities, spacing = 1) {
        const ts = G_TILESIZE;
        const range = spacing * ts;
        for (const e of entities) {
            if (!e || e === mob || e.isDead) continue;
            if (
                Math.abs(e.x - pos.x) <= range &&
                Math.abs(e.y - pos.y) <= range
            )
                return false;
        }
        const me = this.map.entities;
        for (let dy = -spacing; dy <= spacing; dy++) {
            for (let dx = -spacing; dx <= spacing; dx++) {
                if (me.getTileClaim(pos.x + dx * ts, pos.y + dy * ts, mob))
                    return false;
            }
        }
        return true;
    }
}

export default MobAI;
