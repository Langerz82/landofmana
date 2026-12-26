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
import Utils from '../../core/utils.js';
import { Types } from '../../core/common.js';
import MobData from '../../data/mobdata.js';
import { mobState, G_TILESIZE } from '../../core/constants.js';

// A monster. What it does is in its components, each with its own file:
//   combat    mobcombat.js   damage, crits, gold and XP it is worth
//   aggro     mobaggro.js    who it hates and goes after
//   respawner mobrespawn.js  drops, dying, coming back, returning home
//   aiHandler mobaistate.js  its AI state and roaming
// Call them there (mob.aggro.aggroPlayer(p)). Mob itself has only what every
// character has (getState, getXP, dropGold, onDamage, die, ...), which callers use
// without knowing whether they have a player or a mob. map.entities.mobAI
// (mobai.js) runs them all.
class Mob extends Character {
    constructor(id, kind, x, y, map, mobArea) {
        super(id, Types.EntityTypes.MOB, kind, x, y, map);

        this.world = this.map.entities.world;

        this.combat = new MobCombat(this);
        this.aggro = new MobAggro(this);
        this.respawner = new MobRespawn(this);
        this.aiHandler = new MobAIState(this);

        this.data = MobData.Kinds[this.kind];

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

        const tx = Number(x),
            ty = Number(y);
        this.spawnX = tx;
        this.spawnY = ty;

        this.stats.attack = this.data.attack * this.level;
        this.stats.defense = this.data.defense * this.level;
        this.stats.hpMax = this.getHpMax();
        this.stats.epMax = this.getEpMax();

        this.stats.xp = this.data.xp * this.level;

        // stats.mod (what active skill effects add) is installed by
        // Character, see entity/character/effectstats.js.

        this.hatelist = [];
        this.hateCount = 0;

        this.respawnTimeout = null;
        this.returnTimeout = null;
        this.isDead = false;

        this.aggroRange = this.data.aggroRange;
        this.attackRange = this.data.attackRange;
        this.isAggressive = this.data.isAggressive;

        this.moveSpeed = this.data.moveSpeed;
        this.setMoveRate(this.moveSpeed);

        this.setAttackRate(this.data.attackRate);
        this.aggro.setAggroRate(this.data.reactionDelay >> 2);

        this.aiHandler.setMoveAI(Utils.randomRangeInt(50, 150));

        this.respawner.setItemLoot();

        this.drops = {};
        this.questDrops = {};
        // Mob areas can multiply drop rates (mobarea.js bonusDrop).
        this.bonusDrop =
            mobArea && mobArea.bonusDrop > 0 ? mobArea.bonusDrop : 1;
        this.respawner.setDrops();

        this.spawnDelay = this.data.respawn;
        this.canCall = true;

        this.orientation = Utils.randomOrientation();

        this.target = null;
        this.droppedItem = false;

        this.isBlocking = false;

        this.freeze = false;

        this.aiHandler.setAiState(mobState.IDLE);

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

    getXP() {
        return this.combat.getXP();
    }

    onKilled(callback) {
        this.on_killed_callback = callback;
    }

    onDamage(attacker, hpMod, epMod, crit, effects, isAttack) {
        // EXPLOIT FIX: a dead mob waits for respawn at full HP; damaging it
        // used to kill it again and pay out XP/gold/quest credit again.
        if (this.isDead) return;

        let hpDiff = this.stats.hp;

        super.onDamage(attacker, hpMod, epMod, crit, effects, isAttack);

        hpDiff -= this.stats.hp;
        if (hpDiff > 0) {
            this.onHitByEntity(attacker, hpDiff);
        }

        if (this.stats.hp <= 0) {
            this.die(attacker);
        }
    }

    destroy() {
        this.isDead = true;
        this.endEffects();
        this.aggro.forgetEveryone();
        this.clearTarget();

        this.resetBars();
        this.respawner.resetPosition();
        this.respawner.handleRespawn();

        this.damageCount = {};
        this.dealtCount = {};
    }

    onHitEntity(target, dmg) {
        if (!Object.hasOwn(this.dealtCount, target.id))
            this.dealtCount[target.id] = 0;
        this.dealtCount[target.id] += dmg;
    }

    onHitByEntity(target, dmg) {
        if (!Object.hasOwn(this.damageCount, target.id))
            this.damageCount[target.id] = 0;
        this.damageCount[target.id] += dmg;
    }

    resetBars() {
        this.stats.hp = this.stats.hpMax;
        this.stats.ep = this.stats.epMax;
    }

    move(x, y) {
        this.setPosition(x, y);
    }

    distanceToPos(x, y) {
        return Utils.distanceTo(this.x, this.y, x, y);
    }

    Speech(key, value) {
        return null;
    }

    getState() {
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

    die(attacker) {
        const self = this;

        this.map.entities.sendNeighbours(this, this.despawn());

        for (const attacker of this.getKillers()) {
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

        this.clearAttackerRefs();

        super.die(attacker);

        this.destroy();
    }

    // Everyone credited for this mob's death (damage, XP): its current
    // attackers, plus the players who damaged it but are no longer on that
    // list -- a player who changes target is taken off it, and used to lose
    // all their credit. Not the dead, or those who left the map or the game.
    getKillers() {
        const killers = new Set(this.attackers.values());
        for (const id of Object.keys(this.damageCount)) {
            const entity = this.map.entities.getEntityById(Number(id));
            if (
                entity &&
                entity.type === Types.EntityTypes.PLAYER &&
                !entity.isDead
            )
                killers.add(entity);
        }
        return killers;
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

    isOverlappingEntity(entity) {
        const a = this._tileOf(this),
            b = this._tileOf(entity);
        return a[0] === b[0] && a[1] === b[1];
    }

    dropGold() {
        return this.combat.dropGold();
    }
}

export default Mob;
