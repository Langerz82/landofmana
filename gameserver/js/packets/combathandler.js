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

import Mob from '../entity/mob/mob.js';
import Player from '../entity/player/player.js';
import Messages from '../message.js';
import Formulas from '../formulas.js';
import { ATTACK_INTERVAL, mobState, G_DEBUG } from '../constants.js';

// The only map where players can attack each other.
const PVP_MAP = 'map3';

// Split out of packethandler.js (see that file's dispatch table) as part of
// breaking up a single ~1300-line class -- this is the melee/skill-damage
// combat path: CW_ATTACK handling, the queued-attack-while-moving flow, and
// damage calculation. Follows the same constructor(packetHandler) convention
// already used by partyhandler.js/shophandler.js: cache the owning
// PacketHandler plus the couple of properties (player, world) every method
// here actually needs, and reach back through `this.ph` for anything that
// belongs to the core packet-handling surface (send/sendPlayer) or to
// another split-out handler (skillActionHandler).
class CombatHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.player = this.ph.player;
        this.world = this.ph.world;
    }

    // `heldUntil`: set when this is an attack that arrived early and was held
    // until it was due (the due time it was held for).
    handleAttack(message, heldUntil) {
        const self = this;
        // FIX: removed `const time = parseInt(message[0]);` -- never used
        // anywhere in this method; computed on every single attack packet
        // for no purpose.
        const p = this.player;

        if (p.isDead || !p.map) return;

        // Attacking cancels a harvest right away.
        p.harvest.cancel();

        // Attack rate: one attack every ATTACK_INTERVAL (1000ms), timed
        // against when the next attack is due rather than the gap since the
        // last packet. This used to drop any attack arriving less than
        // ATTACK_INTERVAL - 50ms after the previous *hit was processed* --
        // so ordinary network jitter (or a hit processed late because the
        // player was still moving) silently threw away attacks the client
        // had already shown. Now:
        // - an attack that arrives early is held and runs when it's due;
        //   while one is held, any further attack is dropped (the client
        //   only sends one per 1000ms, so a second one this early is a
        //   duplicate or a client attacking too fast);
        // - a held attack's next one is due ATTACK_INTERVAL after the time
        //   it was due, so a steady stream of attacks lands exactly every
        //   1000ms however the packets bunch up; one that arrives late
        //   starts the next interval from now.
        // Held with its own setTimeout (at most one per player) rather than
        // the shared Scheduler, whose 50ms tick would make it land late.
        if (p.pendingAttack && heldUntil === undefined) {
            if (G_DEBUG) console.warn('attack dropped: one is already held');
            return;
        }
        const now = Date.now();
        const due = p.nextAttackTime || 0;
        if (now < due) {
            if (G_DEBUG) console.warn('attack early: held ' + (due - now) + 'ms');
            p.pendingAttack = setTimeout(function () {
                p.pendingAttack = null;
                self.handleAttack(message, due);
            }, due - now);
            return;
        }
        p.nextAttackTime =
            (heldUntil === due ? due : now) + ATTACK_INTERVAL;

        if (p.isMoving() || p.isMovingPath()) {
            p.attackQueue = message;
        } else {
            self.handleHitEntity(p, message);
        }
    }

    processAttack() {
        const p = this.player;

        if (p.attackQueue) {
            this.handleHitEntity(p, p.attackQueue);
            p.attackQueue = null;
        }
    }

    handleHitEntity(sEntity, message) {
        // 8
        const self = this;
        const p = this.player;

        const targetId = parseInt(message[1]),
            orientation = parseInt(message[2]),
            skillId = parseInt(message[3]);

        // PERF/FIX: every console.warn/console.info below in this reject-path
        // sequence used to run unconditionally. These are all reached by
        // rejected CW_ATTACK packets, and unlike the equivalent "happy path"
        // logging elsewhere in this codebase (which is G_DEBUG-gated),
        // rejection is entirely client-controlled -- a client attacking
        // faster than ATTACK_INTERVAL, out of range, or at an invalid
        // target hits these on every packet at whatever rate the connection
        // allows. That's a client-triggerable log-volume/string-concat cost
        // vector, not just diagnostic noise. Gated the same way the rest of
        // this codebase gates per-packet logging.
        if (targetId < 0) {
            if (G_DEBUG) console.warn('invalid targetId');
            return;
        }

        const tEntity = sEntity.map.entities.getEntityById(targetId);
        if (!tEntity) {
            if (G_DEBUG) console.warn('invalid entity');
            return;
        }

        // FIX: nothing here rejected `targetId === sEntity.id` -- a client
        // could send CW_ATTACK naming its own entity id. Every gate below
        // (the PvP level-diff check, canReach()/distance, attackedTime)
        // trivially passes at distance 0, so `dealDamage` ran with attacker
        // === target: real self-damage applied, and if it killed the
        // player, `sEntity.pStats.pk++`/`tEntity.pStats.pd++` both
        // incremented on the very same player (corrupting their kill/death
        // stats) alongside a COMBAT_PLAYERKILLED broadcast naming the same
        // player as both killer and victim.
        if (tEntity === sEntity) {
            if (G_DEBUG) console.warn('cannot attack self');
            return;
        }

        if (!this.canAttackTarget(sEntity, tEntity)) return;

        // TODO fill sEntity, tEntity.

        if (sEntity.map.isColliding(sEntity.x, sEntity.y)) {
            if (G_DEBUG)
                console.warn(
                    'char.isColliding(' +
                        sEntity.id +
                        ',' +
                        sEntity.x +
                        ',' +
                        sEntity.y +
                        ')'
                );
            return;
        }

        sEntity.setOrientation(orientation);
        sEntity.engage(tEntity);

        if (sEntity === this.player) {
            if (!sEntity.canReach(tEntity)) {
                if (G_DEBUG) {
                    console.info('Player not close enough!');
                    console.info('p.x:' + sEntity.x + ',p.y:' + sEntity.y);
                    console.info('e.x:' + tEntity.x + ',e.y:' + tEntity.y);
                    console.info(
                        'dx:' +
                            Math.abs(sEntity.x - tEntity.x) +
                            ',dy:' +
                            Math.abs(sEntity.y - tEntity.y)
                    );
                }
                return;
            }

            if (!sEntity.attackedTime.isOver()) {
                if (G_DEBUG) console.warn('attackedTime is not over.');
                return;
            }
            sEntity.isHarvesting = false;
        }

        // FIX: a skill armed on an attack (skillId >= 0) used to be applied
        // above, before setOrientation() and the canReach() gate. A player
        // who had just walked up to the target was still facing their walk
        // direction server-side at that point, so handleSkill()'s own
        // canReach() check failed and the skill was silently dropped while
        // the attack itself still landed. Apply it here, once the attack's
        // orientation, range and timing checks have passed (and, since
        // handleAttack() queues attacks while moving, after the move ends) -
        // still before the attack's own damage, so the skill applies first.
        if (skillId >= 0) {
            this.ph.skillActionHandler.handleSkill([
                skillId,
                targetId,
                tEntity.x,
                tEntity.y
            ]);
        }

        sEntity.isBlocking = false;
        sEntity.hasAttacked = true;

        const fnDamage = function (sEntity, tEntity, damageObj) {
            if (sEntity instanceof Player && tEntity instanceof Mob) {
                tEntity.mobAI.checkHitAggro(tEntity, sEntity);
            }
            self.dealDamage(sEntity, tEntity, damageObj.damage, damageObj.crit);
        };

        if (sEntity.effectHandler) {
            sEntity.effectHandler.interval('beforehit', {});
        }
        const damageObj = this.calcDamage(sEntity, tEntity, null, 0); // no skill

        if (sEntity.effectHandler) {
            const object = {
                "damage": damageObj.damage
            };
            sEntity.effectHandler.interval('onhit', object);
            for (const skillEffect of sEntity.activeEffects) {
                const data = skillEffect.data;
                if (
                    data.skillType === 'attack' &&
                    data.targetType === 'enemy_aoe'
                ) {
                    const damageObjAOE = this.calcDamageAOE(sEntity, null, 0);
                    for (const target of skillEffect.targets) {
                        if (target === tEntity) continue;
                        // FIX: the area targets were picked when the skill
                        // was cast and were hit again on every later swing
                        // for the effect's whole duration, without the checks
                        // a normal hit gets -- a target that had died, left
                        // the map, gone invincible or (for players) left the
                        // PvP map still took damage.
                        if (
                            !target ||
                            target.isDead ||
                            target.map !== sEntity.map ||
                            !this.canAttackTarget(sEntity, target, true)
                        )
                            continue;
                        fnDamage(sEntity, target, damageObjAOE);
                    }
                }
            }
        }
        fnDamage(sEntity, tEntity, damageObj);


        if (sEntity.effectHandler) {
            sEntity.effectHandler.interval('afterhit', {});
        }
    }

    // Target rules shared by plain attacks (handleHitEntity) and skills
    // (skillactionhandler.js) -- skills used to skip all of these.
    canAttackTarget(sEntity, tEntity, quiet) {
        // ADMIN: admins can't attack anything (mobs or players). Also
        // covers targeted skills, which call this same check.
        if (sEntity.isAdmin) return false;
        // EXPLOIT FIX: dead targets were never rejected. A dead mob stays on
        // the server (invisible, at full HP, at its spawn point) until it
        // respawns, so a modified client could keep "killing" it for XP,
        // gold and quest progress with no respawn wait and no risk. A dead
        // player could also keep being hit, re-running the death penalty
        // (gold + item drop) on every hit.
        if (tEntity.isDead) return false;
        // EXPLOIT FIX: only mobs and players can be fought. Moving NPCs are
        // Characters too but have no `combat`, so attacking one threw (and
        // logged a stack trace) on every swing, and targeted skills could
        // apply their effects to NPCs.
        if (!(tEntity instanceof Mob || tEntity instanceof Player)) return false;
        // PvP is only allowed on map3 (any split part of it -- groupName
        // strips the "/part" suffix). Everywhere else players can't
        // attack each other.
        if (
            tEntity instanceof Player &&
            sEntity instanceof Player &&
            (!sEntity.map || sEntity.map.groupName !== PVP_MAP)
        ) {
            if (G_DEBUG) console.warn('pvp disabled on this map');
            return false;
        }
        // If PvP then both players must be level 20 or higher, and within
        // 10 levels of each other.
        if (
            tEntity instanceof Player &&
            sEntity instanceof Player &&
            (sEntity.level < 20 ||
                tEntity.level < 20 ||
                Math.abs(sEntity.level - tEntity.level) > 10)
        ) {
            if (G_DEBUG) console.warn('pvp invalid diff');
            return false;
        }

        if (tEntity.aiState === mobState.RETURNING) return false;

        if (tEntity.invincible) {
            if (quiet) return false;
            this.ph.sendPlayer(
                new Messages.Notify('CHAT', 'COMBAT_TARGETINVINCIBLE')
            );
            if (G_DEBUG) console.warn('target invincible');
            return false;
        }
        return true;
    }

    calcDamageAOE(sEntity, skill, attackType) {
        const damageObj = {
            damage: 0,
            crit: 0,
            dot: 0
        };

        damageObj.damage = Math.round(Formulas.dmgAOE(sEntity));
        return damageObj;
    }

    calcDamage(sEntity, tEntity, skill, attackType) {
        const damageObj = {
            damage: 0,
            crit: 0,
            dot: 0
        };

        damageObj.damage = Math.round(Formulas.dmg(sEntity, tEntity));
        if (damageObj.damage === 0) return damageObj;

        const canCrit = Formulas.crit(sEntity, tEntity);
        if (canCrit) {
            damageObj.damage *= 2;
            damageObj.crit = 1;
        }
        return damageObj;
    }

    dealDamage(sEntity, tEntity, dmg, crit) {
        if (!tEntity) return;

        if (tEntity instanceof Mob) tEntity.aggroPlayer(sEntity);

        const wasDead = !!tEntity.isDead;
        this.world.handleDamage(tEntity, sEntity, -dmg, crit);
        if (sEntity instanceof Player) sEntity.weaponDamage += dmg;

        if (tEntity instanceof Player) {
            // FIX: only the hit that kills counts. Hitting a player who was
            // already dead (an area attack still holding them as a target)
            // added a PvP kill and announced the kill again on every swing.
            if (tEntity.isDead && !wasDead) {
                if (sEntity === this.player)
                    this.player.map.entities.sendBroadcast(
                        new Messages.Notify('CHAT', 'COMBAT_PLAYERKILLED', [
                            sEntity.name,
                            tEntity.name
                        ])
                    );

                // FIX: was sEntity.pStats.pk++ / tEntity.pStats.pd++ --
                // pStats is an array ([pk, pd], saved as pStats.join(','),
                // see user/worldhandler.js), so those named properties were
                // never saved and every PvP kill/death was lost on logout.
                // Index 0 = kills, 1 = deaths (new players start at "0,0").
                sEntity.pStats[0] = (sEntity.pStats[0] || 0) + 1;
                tEntity.pStats[1] = (tEntity.pStats[1] || 0) + 1;
            }
        }
    }
}

export default CombatHandler;
