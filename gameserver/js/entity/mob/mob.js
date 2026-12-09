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

import Character from '../character/character.js';
import MobCombat from './mobcombat.js';
import MobAggro from './mobaggro.js';
import MobRespawn from './mobrespawn.js';
import MobAIState from './mobaistate.js';
import Utils from '../../utils.js';
import { Types } from '../../common.js';
import MobData from '../../data/mobdata.js';
import { mobState, G_TILESIZE } from '../../constants.js';

// mob.js was split into entity/components/mobaggro.js (hate-list tracking
// + aggro decisions), entity/components/mobrespawn.js (boss/loot/drop
// setup + the death -> respawn -> return-to-spawn lifecycle), and
// entity/components/mobaistate.js (roam/move-tick AI state hooks), plus
// dropGold/getXP moving into the pre-existing entity/components/
// mobcombat.js. Every extracted method keeps a thin delegate here (see
// below) so no external call site (callbacks/mobcallback.js, mobai.js,
// packets/combathandler.js, etc.) had to change. Methods that call
// super.X() (onDamage, canReach, followAttack, die) can't be delegate-
// wrapped that way and stay directly on Mob, same reasoning as Player's
// onDamage/modHp/modEp.
class Mob extends Character {
    constructor(id, kind, x, y, map, mobArea) {
        //console.info("map.index"+map.index);
        super(id, Types.EntityTypes.MOB, kind, x, y, map);

        this.world = this.map.entities.world;

        //console.info("constructor x:"+x+",y:"+y);
        //console.info("this.kind="+this.kind);

        this.combat = new MobCombat(this);
        this.aggro = new MobAggro(this);
        this.respawner = new MobRespawn(this);
        this.aiHandler = new MobAIState(this);

        this.data = MobData.Kinds[this.kind];
        //console.info(JSON.stringify(this.data));

        if (this.data.level > 0) this.level = this.data.level;
        else {
            if (mobArea)
                // Weighted by mobArea.weight when the area defines one
                // (see MobArea.getRandomLevel); otherwise uniform, same as
                // before.
                this.level = mobArea.getRandomLevel(
                    Math.max(this.data.minLevel, mobArea.minLevel),
                    Math.min(this.data.maxLevel, mobArea.maxLevel)
                );
            else
                this.level = Utils.randomRangeInt(
                    this.data.minLevel,
                    this.data.maxLevel
                );
        }
        // NOTE: was `this.level = this.level;` -- a no-op self-assignment
        // left over from a previous edit (this.level is already fully set by
        // whichever branch above ran). Removed rather than "fixed", since
        // there's nothing for it to do.

        const tx = Number(x),
            ty = Number(y);
        this.spawnX = tx;
        this.spawnY = ty;

        //this.stats = {};
        this.stats.attack = this.data.attack * this.level;
        this.stats.defense = this.data.defense * this.level;
        this.stats.hpMax = this.getHpMax();
        //console.info("this.data.hp="+this.data.hp);
        //this.stats.hpMax = this.stats.hp;
        //console.info("this.stats.hpMax="+this.stats.hpMax);
        this.stats.epMax = this.getEpMax();
        //this.stats.epMax = this.stats.ep;

        this.stats.xp = this.data.xp * this.level;
        //this.setHpMax();
        //this.setEpMax();

        // stats.mod (what active skill effects add) is installed by
        // Character, see entity/character/effectstats.js.

        this.hatelist = [];
        this.hateCount = 0;
        //this.tankerlist = [];

        this.respawnTimeout = null;
        this.returnTimeout = null;
        this.isDead = false;

        this.aggroRange = this.data.aggroRange;
        this.attackRange = this.data.attackRange;
        this.isAggressive = this.data.isAggressive;

        this.moveSpeed = this.data.moveSpeed;
        this.setMoveRate(this.moveSpeed);

        this.setAttackRate(this.data.attackRate);
        this.setAggroRate(this.data.reactionDelay >> 2);

        this.setMoveAI(Utils.randomRangeInt(50, 150));

        this.setItemLoot();

        this.drops = {};
        this.questDrops = {};
        // Mob areas can multiply drop rates (mobarea.js bonusDrop).
        this.bonusDrop =
            mobArea && mobArea.bonusDrop > 0 ? mobArea.bonusDrop : 1;
        this.setDrops();

        this.spawnDelay = this.data.respawn;
        this.canCall = true;

        this.orientation = Utils.randomOrientation();

        this.target = null;
        this.droppedItem = false;

        this.isBlocking = false;

        this.freeze = false;

        this.setAiState(mobState.IDLE);

        this.effects = {};

        this.activeEffects = [];

        this.damageCount = {};
        this.dealtCount = {};

        this.creatureMulti = 1;

        this.resetHp();
        this.resetEp();
    }

    // ADMIN: lets an admin-placed mob (see map/mapentitystore.js) use a
    // fixed level instead of a random roll. Recomputes every level-scaled
    // stat exactly the way the constructor does, then refills HP/EP.
    setLevel(level) {
        level = parseInt(level, 10);
        if (!(level > 0)) return;
        this.level = level;
        this.stats.attack = this.data.attack * level;
        this.stats.defense = this.data.defense * level;
        this.stats.xp = this.data.xp * level;
        // getHpMax() already applies creatureMulti (boss scaling).
        this.stats.hpMax = this.getHpMax();
        this.stats.epMax = this.getEpMax();
        this.resetHp();
        this.resetEp();
    }

    // BALANCE: overrides Character's (charactercombat.js), which just
    // returns stats.hpMax. Computed from data + level so resetHp() and
    // setLevel() always agree. Was hp(=150*hpMod)*level - 40 (~7500 for a
    // standard lv50 mob vs ~6000 player HP); now hpMod*(40 + 65*level),
    // which with MobCombat/PlayerCombat damage gives ~4-8 hits to kill a
    // same-level mob. creatureMulti is the boss multiplier (createBoss).
    getHpMax() {
        const multi = this.creatureMulti || 1;
        const hp = this.data.hpMod * (40 + 65 * this.level) * multi;
        return Math.max(1, ~~hp);
    }

    // No mob in shared/data/mobs.json sets epMod (data.ep = 0), so this is
    // 0 today; kept level-scaled for any mob that does.
    getEpMax() {
        return ~~(this.data.ep * this.level);
    }

    // --- Aggro / hate-list delegates (entity/components/mobaggro.js) ---
    createBoss(multi) {
        return this.respawner.createBoss(multi);
    }

    getXP() {
        return this.combat.getXP();
    }

    setMoveAI(duration) {
        return this.aiHandler.setMoveAI(duration);
    }
    canMoveAI() {
        return this.aiHandler.canMoveAI();
    }
    resetMoveAI(time) {
        return this.aiHandler.resetMoveAI(time);
    }

    setAggroRate(duration) {
        return this.aggro.setAggroRate(duration);
    }
    canAggro() {
        return this.aggro.canAggro();
    }
    resetAggro(time) {
        return this.aggro.resetAggro(time);
    }

    onKilled(callback) {
        this.on_killed_callback = callback;
    }

    /*onDeath(callback) {
      this.on_death_callback = callback;
    },*/

    onDamage(attacker, hpMod, epMod, crit, effects, isAttack) {
        // EXPLOIT FIX: a dead mob waits for respawn at full HP; damaging it
        // used to kill it again and pay out XP/gold/quest credit again.
        if (this.isDead) return;
        const hp = this.stats.hp;
        //var dmgRatio = (hpMod / this.stats.hpMax);
        //log.info("dmgRatio: "+dmgRatio)

        let hpDiff = this.stats.hp;

        super.onDamage(attacker, hpMod, epMod, crit, effects, isAttack);

        hpDiff -= this.stats.hp;
        if (hpDiff > 0) {
            //console.info ("onDamage hpDiff:"+hpDiff)
            this.onHitByEntity(attacker, hpDiff);
        }

        if (this.stats.hp <= 0) {
            this.die(attacker);
        }
    }

    destroy() {
        this.isDead = true;
        this.endEffects();
        this.forgetEveryone();
        //this.clearAttackerRefs();
        //this.removeAttackers();
        this.clearTarget();

        this.resetBars();
        this.resetPosition();
        this.handleRespawn();

        this.damageCount = {};
        this.dealtCount = {};
    }

    onHitEntity(target, dmg) {
        if (!this.dealtCount.hasOwnProperty(target.id))
            this.dealtCount[target.id] = 0;
        this.dealtCount[target.id] += dmg;
    }

    onHitByEntity(target, dmg) {
        if (!this.damageCount.hasOwnProperty(target.id))
            this.damageCount[target.id] = 0;
        this.damageCount[target.id] += dmg;
    }

    resetBars() {
        this.stats.hp = this.stats.hpMax;
        this.stats.ep = this.stats.epMax;
    }

    /*receiveDamage(points, playerId) {
        this.stats.hp -= points;
        if (this.stats.hp < 0) {
          this.stats.hp = 0;
        }
    },*/

    hates(entity) {
        return this.aggro.hates(entity);
    }

    increaseHateFor(entity, points) {
        return this.aggro.increaseHateFor(entity, points);
    }

    getMostHated() {
        return this.aggro.getMostHated();
    }

    forgetPlayer(playerId) {
        return this.aggro.forgetPlayer(playerId);
    }

    forgetEveryone() {
        return this.aggro.forgetEveryone();
    }

    // --- Respawn / spawn-lifecycle delegates (entity/components/mobrespawn.js) ---
    execRespawn() {
        return this.respawner.execRespawn();
    }

    handleRespawn() {
        return this.respawner.handleRespawn();
    }

    onRespawn(callback) {
        return this.respawner.onRespawn(callback);
    }

    respawn() {
        return this.respawner.respawn();
    }

    resetBehaviour() {
        return this.respawner.resetBehaviour();
    }

    resetPosition() {
        return this.respawner.resetPosition();
    }

    returnToSpawn() {
        return this.respawner.returnToSpawn();
    }

    onMove(callback) {
        this.moveCallback = callback;
    }

    move(x, y) {
        this.setPosition(x, y);
        //this.orientation = Utils.getOrientationFromLastMove(this);
        if (this.moveCallback) {
            this.moveCallback(this);
        }
    }

    distanceToPos(x, y) {
        return Utils.distanceTo(this.x, this.y, x, y);
    }

    setItemLoot() {
        return this.respawner.setItemLoot();
    }

    setDrops() {
        return this.respawner.setDrops();
    }

    Speech(key, value) {
        return null;
    }

    getState() {
        //console.info("mob_state:"+JSON.stringify(basestate.concat(state)));
        return this._getBaseState().concat([
            this.level,
            this.stats.hp,
            this.stats.hpMax,
            // Whether this mob attacks on sight -- its kind's isAggressive,
            // or its area's / entity.json's "aggro" override. The clients
            // colour aggressive mobs' names red from it.
            this.isAggressive ? 1 : 0
        ]);
    }

    // --- AI-state delegates (entity/components/mobaistate.js) ---
    setAiState(state) {
        return this.aiHandler.setAiState(state);
    }

    die(attacker) {
        const self = this;

        //console.info("Entity is dead");

        // FIX: was `sendBroadcast(this.despawn())` -- broadcast the death
        // notification to every player on the whole map, regardless of
        // distance. Mob death is the highest-frequency despawn event in the
        // game (this server targets ~875 mobs across 51 areas under active
        // combat, see G_SPATIAL_SIZE in constants.js), unlike node.js's die()
        // (a much rarer event), which already scopes its despawn to nearby
        // players via sendNeighbours(). despawn() returns the same
        // Messages.Despawn(this) node.js's own despawn broadcast uses, so
        // this switches to the same nearby-only scoping.
        this.map.entities.sendNeighbours(this, this.despawn());

        // SIMPLIFY/PERF: `attackers` is a Map now (see character.js
        // constructor) -- underscore's _.each() reads plain-object keys via
        // Object.keys(), which is always empty for a Map, so the old
        // `_.each(this.attackers, ...)` here would have silently iterated
        // zero attackers after that change. Iterating .values() directly
        // avoids that trap entirely.
        for (const attacker of this.attackers.values()) {
            if (self.on_killed_callback) {
                self.on_killed_callback(
                    attacker,
                    self.damageCount[attacker.id]
                );
            }
            attacker.onKillEntity(
                self,
                self.damageCount[attacker.id],
                self.dealtCount[attacker.id]
            );
        }

        // FIX: `super.die(attacker)` (Character.die(), character.js) calls
        // `this.removeAttackers()`, clearing this mob's own `attackers` Map,
        // before this method's `this.destroy()` call below reaches
        // `forgetEveryone()` -> `clearAttackerRefs()`. clearAttackerRefs()'s
        // whole job is to walk `this.attackers` and tell each attacking
        // player to drop *this mob* from *their own* `attackers` Map
        // (`c.removeAttacker(self)`) -- but by the time it used to run,
        // `this.attackers` was already empty (cleared above), so it silently
        // iterated zero entries and never reached a single player. Every
        // player who ever landed a hit on a mob that fought back (i.e.
        // essentially any mob, via handleMobHate()'s createAttackLink())
        // kept that dead mob stuck in their own `attackers` Map forever --
        // and worldserver.js's passive regen tick gates on
        // `!player.isAttacked()` (`attackers.size !== 0`), so this
        // permanently disabled passive HP regeneration for that player for
        // the rest of their session. Calling clearAttackerRefs() here, while
        // `this.attackers` is still populated (same map the notify loop
        // above already read from), lets it actually reach the attackers
        // it's meant to clean up. destroy()'s own
        // forgetEveryone() -> clearAttackerRefs()/removeAttackers() calls are
        // left in place below as harmless no-ops on the by-then-already-empty
        // map, rather than reordering destroy()'s internals for every other
        // caller of it.
        this.clearAttackerRefs();

        super.die(attacker);

        this.destroy();
    }

    onKillEntity(attacker) {}

    // Tile this mob / another entity is standing on, as [gx, gy].
    _tileOf(entity) {
        return [
            Math.floor(entity.x / G_TILESIZE),
            Math.floor(entity.y / G_TILESIZE)
        ];
    }

    canReach(entity) {
        // FIX (mobs not attacking an off-centre player): melee reach used to be a
        // straight-line distance of at most one tile (16 px). Mobs now stand on
        // the centre of a tile next to the target's tile (mobai.js
        // predictedTile()), but a player can stand anywhere inside their tile, so
        // that distance ranges from 8 to 23 px and the mob could arrive and still
        // be "out of reach". Melee mobs reach the four tiles next to their own
        // instead (not diagonals, like the spots they pick). Ranged mobs keep the
        // distance check. Only Mob is changed - player attack validation still
        // uses Character.canReach().
        if (this.attackRange === 1) {
            const a = this._tileOf(this),
                b = this._tileOf(entity);
            return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;
        }
        const o = this.orientation;
        this.lookAtEntity(entity);
        const res = super.canReach(entity);
        this.orientation = o;
        return res;
    }

    // FIX: "overlapping" (mobai.js: step off a character it is standing on) used
    // to mean within 15 px, so a mob on the tile next to an off-centre player
    // (as little as 8 px away) counted as standing on it. Same tile instead.
    isOverlappingEntity(entity) {
        const a = this._tileOf(this),
            b = this._tileOf(entity);
        return a[0] === b[0] && a[1] === b[1];
    }

    dropGold() {
        return this.combat.dropGold();
    }

    returnedToSpawn() {
        return this.respawner.returnedToSpawn();
    }

    handleMobHate(tEntity, hatePoints) {
        return this.aggro.handleMobHate(tEntity, hatePoints);
    }

    aggroPlayer(player, dmg) {
        return this.aggro.aggroPlayer(player, dmg);
    }

    goRoam(pos) {
        return this.aiHandler.goRoam(pos);
    }

    canRoam() {
        return this.aiHandler.canRoam();
    }

    // `entity` is anything with x/y: mobai.js passes the target's predicted tile
    // (EntityMoving.predictTile(): its next tile while moving, else its own tile),
    // so the prediction no longer happens here.
    followAttack(entity) {
        return super.followAttack(entity);
    }
}

export default Mob;
