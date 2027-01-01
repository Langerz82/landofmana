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

import Utils from '../../../shared/server/serverutils.js';
import Formulas from '../../combat/formulas.js';
import { Types } from '../../core/common.js';
import { mobState, G_TILESIZE, G_DEBUG } from '../../core/constants.js';

// A mob that has no way to reach its target for this long goes home.
const GIVE_UP_MS = 3000;

class MobAI {
    constructor(world, map) {
        this.world = world;
        this.map = map;
        this.mobsToRespawn = [];
    }

    checkHitAggro(mob, sEntity) {
        if (mob.isAttacking()) return;

        if (mob.aiState !== mobState.IDLE) return;

        if (mob.hasTarget()) return;

        if (mob.isAttackedBy(sEntity)) mob.aggro.aggroPlayer(sEntity);
        return;
    }

    checkAggro(mob) {
        // Cache frequently accessed properties
        const now = Date.now();
        if (now - mob.lastAggroCheck < 1000) return;
        mob.lastAggroCheck = now;

        if (mob.isAttacking() || !mob.isAggressive) {
            return;
        }

        if (mob.aiState !== mobState.IDLE) {
            return;
        }

        if (mob.hasTarget()) {
            return;
        }

        if (!mob.aiHandler.canMoveAI()) return;

        const players = this.map.entities.getPlayerAround(mob, mob.aggroRange);
        const level = mob.level * 2;
        for (const player of players) {
            if (player.isDead) {
                continue;
            }

            if (player.isLoadingMap()) continue;

            // ADMIN: admins never draw aggro.
            if (player.isAdmin) continue;

            if (level >= player.level) {
                mob.aggro.aggroPlayer(player);
            }
        }
    }

    checkHit(mob) {
        if (mob.aiState !== mobState.ATTACKING) return;

        if (!mob.target || mob.freeze) return;

        // Back in the middle of the fight after losing their connection: it waits for
        // them, or reconnecting would be a way out.
        if (mob.target.isLoadingMap()) return;

        if (!mob.canReach(mob.target)) {
            mob.aiHandler.setAiState(mobState.CHASING);
            return;
        }

        // Standing on top of its target, or of another character (two mobs on one
        // tile attacking the same player): step out to a free spot next to the
        // target, then carry on attacking (CHASING -> checkChase() puts it back to
        // ATTACKING once it's in range). follow() -> getClosestSpot() skips spots
        // taken by other characters; with none free it stays put and attacks.
        // Throttled by the same move cooldown as chasing, so it isn't checked
        // every tick.
        if (!mob.isMovingPath() && mob.aiHandler.canMoveAI()) {
            const around = mob.map.entities.getCharactersAround(mob, 1);
            if (mob.isOverlapping(around)) {
                mob.aiHandler.setMoveAI(Utils.randomRangeInt(25, 50));
                mob.forceStop();
                mob.follow(this.predictedTile(mob.target));
                if (mob.path) {
                    mob.aiHandler.setAiState(mobState.CHASING);
                    return;
                }
            }
        }

        if (mob.canAttack()) {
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
                // Out of the queue first, and an error stays with this mob: it
                // would come up again every time, before any other mob's turn.
                this.mobsToRespawn.splice(i, 1);
                try {
                    mob.respawner.execRespawn();
                } catch (err) {
                    console.error(
                        'mobAI: respawn of mob ' + mob.id + ' (kind ' + mob.kind + ') on ' +
                            this.map.name + ' failed, trying again later: ' + ((err && err.stack) || err)
                    );
                    if (mob.isDead) {
                        mob.respawnTime = now;
                        this.mobsToRespawn.push(mob);
                    }
                }
            }
        }

        const mobs = this.map.entities.mobs.values();
        for (const mob of mobs) {
            if (mob.isDead || mob.freeze) continue;

            if (mob.aiState === mobState.RETURNING) continue;

            if (mob.aggro.canAggro()) this.checkAggro(mob);
            if (mob.hasTarget()) {
                this.checkChase(mob);
                this.checkHit(mob);
            }
        }
    }

    checkChase(mob) {
        const target = mob.target;
        if (mob.aiState === mobState.RETURNING) return;

        if (mob.freeze) {
            return;
        }

        if (target.isDead) {
            mob.respawner.returnToSpawn();
            return;
        }

        if (mob.aiState === mobState.IDLE) {
            mob.aiHandler.setAiState(mobState.AGGRO);
        }

        if (!(
            mob.aiState === mobState.AGGRO || mob.aiState === mobState.CHASING
        )) {
            return;
        }

        if (!mob.canReach(target)) {
            if (mob.isMovingPath()) {
                mob.stuckSince = 0;
                return;
            }

            if (mob.isMoving() && target.isMoving()) {
                if (G_DEBUG)
                    console.info(
                        mob.id + ' monster and target is moving so abort.'
                    );
                return;
            }

            if (mob.aiHandler.canMoveAI()) {
                if (this.checkReturn(mob)) return;

                const dest = this.predictedTile(target);
                if (
                    !target.isMoving() &&
                    mob.ptx === dest.x &&
                    mob.pty === dest.y
                ) {
                    if (this.checkGiveUp(mob)) return;
                    mob.aiHandler.setMoveAI(Utils.randomRangeInt(25, 50));
                    return;
                }

                mob.aiHandler.setMoveAI(Utils.randomRangeInt(25, 50));
                mob.ptx = dest.x;
                mob.pty = dest.y;

                const spot = mob.followAttack(dest);
                if (mob.path) {
                    mob.stuckSince = 0;
                    mob.aiHandler.setAiState(mobState.CHASING);
                    return;
                }
                if (!spot || (spot.x === mob.x && spot.y === mob.y)) {
                    if (this.isWaitingItsTurn(mob)) mob.stuckSince = 0;
                    else if (this.checkGiveUp(mob)) return;
                    mob.ptx = mob.pty = null;   // retry even if the target doesn't move
                    mob.aiHandler.setAiState(mobState.CHASING);
                    return;
                }
                mob.respawner.returnToSpawn();
                return;
            }
        } else {
            mob.stuckSince = 0;
            if (!mob.isMovingPath()) {
                const entities = mob.map.entities.getCharactersAround(mob, 1);
                if (mob.isOverlapping(entities)) {
                    mob.forceStop();
                    mob.follow(this.predictedTile(mob.target));
                    if (mob.path) return;
                }

                mob.forceStop();
                if (G_DEBUG) console.info(mob.id + ' within range');
                mob.aiHandler.setAiState(mobState.ATTACKING);
            }
        }
    }

    // Called while a mob has no way to reach its target. Standing there for good, it
    // could be shot without ever fighting back. Returns whether it has gone home.
    checkGiveUp(mob) {
        const now = Date.now();
        if (!mob.stuckSince) mob.stuckSince = now;
        if (now - mob.stuckSince < GIVE_UP_MS) return false;
        mob.respawner.returnToSpawn();
        return true;
    }

    // No room next to its target because other mobs are there, fighting it.
    isWaitingItsTurn(mob) {
        for (const other of mob.target.attackers.values())
            if (other !== mob && other.type === Types.EntityTypes.MOB && other.canReach(mob.target)) return true;
        return false;
    }

    // Where to aim for the target: while it is moving, its predicted tile as {x, y}
    // (EntityMoving.predictTile()); otherwise (standing still, or no predictTile())
    // its actual position.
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
            this.world.handleDamage(mob.target, mob, -dmg, mob.criticalHit);
            if (!mob.target) {
                mob.respawner.returnToSpawn();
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
            entity.respawner.returnToSpawn();
            return true;
        }

        if (
            entity.distanceToPos(entity.spawnX, entity.spawnY) >=
                16 * G_TILESIZE ||
            (et && entity.distanceToPos(et.x, et.y) >= 12 * G_TILESIZE)
        ) {
            if (G_DEBUG) console.info('RETURN TO SPAWN!');
            entity.respawner.returnToSpawn();
            return true;
        }
        return false;
    }

    // Mobs near any of the players wander about. Each has its chance once, however many
    // players are around it.
    Roaming(players) {
        const maxDistance = 6;

        const mobs = new Set();
        for (const player of players)
            for (const mob of this.map.entities.getMobsAround(player, 32)) mobs.add(mob);
        for (const mob of mobs) {
            const rand = Utils.randomInt(10) === 0;
            if (!rand) continue;

            if (mob.aiHandler.canRoam()) {
                const area = mob.area;
                // A mob an admin placed (/spawn) has no area and doesn't roam.
                if (!area) continue;

                const dist = Utils.randomInt(maxDistance); // tiles
                const nearby = this.map.entities.getEntitiesAround(
                    mob,
                    maxDistance + 1
                );
                let pos = null;
                for (let tries = 0; tries < 10 && !pos; tries++) {
                    const cand = area._getRandomPositionForEntity(
                        mob,
                        dist * G_TILESIZE,
                        20
                    );
                    // nowhere to stand around here: more tries won't help
                    if (!cand) break;
                    if (this._isRoamSpotFree(mob, cand, nearby)) pos = cand;
                }
                if (!pos) continue;

                if (!(pos.x === mob.x && pos.y === mob.y)) {
                    mob.aiHandler.goRoam(pos, dist);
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
