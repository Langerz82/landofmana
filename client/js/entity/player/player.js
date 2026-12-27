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

// Converted from AMD (define) + Class.extend to a native ES6 module/class.

// TODO - Make Death Sprite seperate instead of changing Armor Sprite.
import Character from '../character/character.js';
import PlayerCombat from './playercombat.js';
import PlayerItems from './playeritems.js';
import AppearanceData from '../../data/appearancedata.js';
import { game } from '../../context.js';
import { G_TILESIZE, G_LATENCY, G_UPDATE_INTERVAL } from '../../constants.js';
import Types from '../../../shared/js/gametypes.js';
import ItemTypes from '../../../shared/js/itemtypes.js';
import Utils from '../../utils.js';
import log from '../../log.js';

export default class Player extends Character {
    constructor(id, type, map, kind, name) {
        super(id, type, map, kind);

        this.name = name;

        this.rights = 0;

        this.moveSpeed = 500;
        this.setMoveRate(this.moveSpeed);

        this.atkSpeed = 64;
        this.setAttackRate(64);

        // FIX: this.attackRange was never initialized here - it only ever got set later by
        // setRange() (called once when the initial player/equipment data arrives from the
        // server, and again on equip/unequip). Until then it stayed `undefined`, so
        // canReach()/canReachTarget() (character.js) always fell through both the `=== 1`
        // and `> 1` branches and returned false, no matter how close the target was. That
        // silently broke any "is the target already in reach" check done before setRange()
        // had run. Default to melee range (1) so canReach() is correct immediately;
        // setRange() still overrides this once real weapon data is available.
        this.setAttackRange(1);

        this.level = 0;

        this.stats = {
            exp: {}
        };

        this.orientation = Types.Orientations.DOWN;
        this.keyMove = false;
        this.pendingKeyOrientation = null;

        this.fsm = 'IDLE';
        this.sprites = [null, null];
        this.pjsSprites = [null, null];
        this.oldSprites = [null, null];

        this.items = new PlayerItems(this);
        this.combat = new PlayerCombat(this);
    }

    isMovingAll() {
        return (
            !this.freeze &&
            (this.isMoving() || this.orientation !== Types.Orientations.NONE)
        );
    }

    setSkill(index, exp) {
        this.skillHandler.add(index, exp);
    }

    setSkills(skillExps) {
        this.skillHandler.addAll(skillExps);
    }

    getArmorSprite() {
        return this.sprites[0];
    }

    getWeaponSprite() {
        return this.sprites[1];
    }

    isArcher() {
        const weapon = this.items.getWeapon();
        return !!(weapon && ItemTypes.isArcherWeapon(weapon.itemKind));
    }

    // Whether this player's attacks fire arrows (renderer/skillfx.js
    // shootArrow()). Our own player knows its weapon; for others only the
    // weapon's look is sent, and bow looks are "weaponarcher" appearances.
    shootsArrows() {
        if (this === game.player) {
            try {
                return this.isArcher();
            } catch (e) {
                return false;
            }
        }
        const a = AppearanceData[this.weaponAppearance];
        return !!a && a.type === 'weaponarcher';
    }

    setRange() {
        this.setAttackRange(1);
        if (this.isArcher()) {
            this.setAttackRange(10);
        }
    }

    // BALANCE: mirrors gameserver/js/entity/player/player.js. The server
    // is authoritative and sends hpMax/epMax (setHpMax/setEpMax), so these
    // only matter for local resets/previews. Falls back to the last
    // server-sent value until stats have been received.
    getHpMax() {
        if (this.stats.health == null) return this.stats.hpMax;
        return 200 + this.level * 20 + this.stats.health * 40;
    }

    getEpMax() {
        if (this.stats.energy == null) return this.stats.epMax;
        return 200 + this.level * 20 + this.stats.energy * 40;
    }

    canKeyMove() {
        let x = this.x,
            y = this.y;

        // FIX: was offsetting by a bare 1 instead of a full tile (G_TILESIZE), same as
        // Entity.getTilePositionNextTo()/EntityMoving.nextTile() do for this same kind of
        // "position one tile over in this orientation" check. The 1-unit offset left x/y
        // effectively unchanged relative to a G_TILESIZE-sized tile, so this always probed
        // the player's current tile instead of the destination tile.
        switch (this.orientation) {
            case 1:
                y -= G_TILESIZE;
                break;
            case 2:
                y += G_TILESIZE;
                break;
            case 3:
                x -= G_TILESIZE;
                break;
            case 4:
                x += G_TILESIZE;
                break;
        }
        const ov = game.isOverlapping(this, x, y);
        if (ov) log.info('isOverlapping.');
        const ic = game.currentMap.isColliding(x, y);
        if (ic) log.info('isColliding.');
        return !(ov || ic);
    }

    move(time, orientation, state, x, y) {
        const self = this;

        this.setOrientation(orientation);
        if (state === 1 && orientation !== Types.Orientations.NONE) {
            let lockStepTime = G_LATENCY - (Utils.getWorldTime() - time);
            // FIX: Number.prototype.clamp() doesn't exist -- utils.js only
            // defines Utils.clamp(min, max, value) (see the equivalent
            // lockstep calc in clientcallbacks.js). This threw a TypeError
            // on every server-confirmed key-move packet for the local
            // player, crashing the state===1 branch of move() and leaving
            // moving_callback unset (player gets stuck/desynced).
            lockStepTime = Utils.clamp(
                G_UPDATE_INTERVAL,
                G_LATENCY,
                lockStepTime
            );
            console.warn('lockStepTime=' + lockStepTime);

            lockStepTime += G_LATENCY;
            clearTimeout(this.moving_callback);
            this.moving_callback = setTimeout(function () {
                self.forceStop();
                self.setPosition(x, y);
                self.ex = -1;
                self.ey = -1;
                self.moving_callback = null;
                self.walk(orientation);
                self.freeze = false;
                self.keyMove = true;
            }, lockStepTime);
        } else if (state === 0 || orientation === Types.Orientations.NONE) {
            this.ex = x;
            this.ey = y;
            if (!this.movement.inProgress || this.moving_callback) {
                this.forceStop();
                this.setPosition(x, y);
                clearTimeout(this.moving_callback);
                this.moving_callback = null;
            }
        } else if (state === 2 && orientation !== Types.Orientations.NONE) {
            this.forceStop();
            this.setPosition(x, y);
            this.ex = -1;
            this.ey = -1;
            clearTimeout(this.moving_callback);
            this.moving_callback = null;
        }
    }

    onKeyMove(callback) {
        this.key_move_callback = callback;
    }

    hit(orientation) {
        this.fsm = 'ATTACK';
        this.forceStop();
        // FIX: was missing `return` - Character.hit() now returns true on success, but
        // this override discarded it, so makeAttack()'s `if (this.hit() && ...)` always
        // saw undefined/falsy and never sent the attack to the server. Propagate it.
        return super.hit(orientation);
    }

    revive() {
        this.isDead = false;
        this.isDying = false;
        this.freeze = false;
        this.stats.hp = this.stats.hpMax;
        this.stats.ep = this.stats.epMax;
        this.disengage();
    }

    respawn(died = false) {
        // Death only swaps the body (layer 0) for the death sprite; the
        // weapon layer (1) is just hidden while dead. Restoring layer 1 too
        // would bring back the weapon sprite worn *before* the current one
        // (e.g. the sword after equipping a bow).
        if (died) this.restoreSprite(0);
        this.forceStop();
        this.setOrientation(Types.Orientations.DOWN);
        this.idle(this.orientation);
        this.fsm = 'IDLE';
    }

    setPosition(x, y) {
        super.setPosition(x, y);
        this.keyMove = false;

        if (this.holdingBlock) {
            const pos = this.getTilePositionNextTo(this.orientation, 1);
            this.holdingBlock.setPosition(pos[0], pos[1]);
        }
    }

    harvestOn(type) {
        const self = this;
        const tmptype = type;
        const harvest = function () {
            self.setOrientation(self.orientation);
            self.fsm = 'HARVEST';
            self.animate('atk', self.atkSpeed, 1, function () {
                self.idle(self.orientation);
            });
            if (tmptype === 'any') self.hideWeapon = true;
        };
        harvest();
        clearInterval(this.harvestTimeout);
        this.harvestTimeout = setInterval(function () {
            // another player who died or left the screen
            if (self !== game.player && (self.isDying || self.isDead || game.getEntityById(self.id) !== self)) {
                self.endHarvest();
                return;
            }
            if (!self.harvestTimeout) {
                self.forceStop();
                return;
            }
            if (self.target && !(self.target.type === Types.EntityTypes.NODE)) {
                self.forceStop();
                return;
            }
            harvest();
        }, 1000);
        this.startHarvestTime = Date.now();
    }

    // Another player's harvest is over (WC_HARVEST action 2, or they're gone). Not in
    // forceStop(): that also ends the walk up to a tree, which can still be
    // going on here when their harvest starts.
    endHarvest() {
        if (!this.harvestTimeout) return;
        clearInterval(this.harvestTimeout);
        this.harvestTimeout = null;
        this.startHarvestTime = 0;
        this.hideWeapon = false;
        if (this.fsm === 'HARVEST') this.fsm = 'IDLE';
    }

    // Our own player's.
    harvestOff() {
        if (this.fsm === 'HARVEST') {
            clearInterval(this.harvestTimeout);
            this.harvestTimeout = null;
            this.startHarvestTime = 0;
            this.hideWeapon = false;
        }
    }

    /**
     *
     */
    makeAttack(entity) {
        log.info('makeAttack ' + entity.id);
        const time = game.currentTime;

        if (this === entity || this.isDead || this.isDying)
            // sanity check.
            return null;

        if (entity && entity.isDead) {
            this.removeTarget();
            return null;
        }

        // FIX: this used to bail out unconditionally whenever movement.inProgress was true,
        // including the leftover in-progress state left by the arrow-key turn that just
        // faced an already-adjacent entity (turning toward - and getting blocked by - a
        // neighboring entity leaves movement transiently "in progress"). That silently
        // no-op'd the attack on the same call the target got (re)set, forcing a second
        // makePlayerInteractNextTo() call once the movement state settled before the attack
        // would actually go through. Only treat movement as a blocker when the player can't
        // already reach the entity - if they're already in range there's nothing left to
        // walk toward, so any residual movement state doesn't matter.
        if ((this.isMoving() || this.isMovingPath()) && !this.canReach(entity))
            return;

        this.setTarget(entity);

        this.lookAtEntity(entity);
        if (!this.canReach(entity)) {
            if (!this.followAttack(entity)) return 'attack_toofar';
            else {
                return 'attack_moving';
            }
        }
        log.info('CAN REACH TARGET!!');

        // NOTE: canReach() above already encodes the right facing rule per
        // attackRange - melee (attackRange === 1) requires isAdjacentEntity()
        // && isFacingEntity(), ranged (attackRange > 1) is distance-only. A
        // separate, unconditional isFacingEntity() check used to live here;
        // it was correct back when canReach() required facing for every
        // attackRange, but once facing became melee-only, this stray check
        // started rejecting valid ranged attacks (attackRange > 1) whenever
        // the character wasn't facing a target that was nonetheless in
        // range - something canReach() explicitly allows for ranged. Removed
        // rather than scoped to attackRange === 1, since that would just be
        // re-deriving what canReach() already decided.
        if (!this.canAttack(time)) {
            log.info('CANNOT ATTACK DUE TO TIME.');
            return 'attack_outoftime';
        }

        if (this.hit() && this.hasTarget()) {
            if (this.attackSkill) this.attackSkill.activated = true;
            return 'attack_ok';
        }

        return 'attack_aborted';
    }

    resetPosition(x, y) {
        this.movement.stop();
        this.keyMove = false;
        this.forceStop();
        this.setPosition(x, y);
        this.fsm = 'IDLE';
    }

    setSpriteByIndex(index, num) {
        if (index === 1) this.weaponAppearance = num;
        const sprite = game.sprites[AppearanceData[num].sprite];
        this.setSprite(sprite, index);
    }

    // Returns the tiles immediately surrounding (x, y) - the destination
    // tile's four cardinal neighbors, the same candidate set
    // getClosestSpot()/getSpotsAround() (entitymoving.js) build - as
    // {d, x, y} tile nodes, sorted nearest-to-farthest by real-world
    // distance from this player's current position (this.x/this.y).
    // getSpotsAround() already computes `d` that way (it measures from
    // `this`, the entity the method is called on - here, this player), so
    // no extra distance calculation is needed, just the sort. Unlike
    // getClosestSpot(), this returns every candidate node instead of just
    // the nearest one, and doesn't filter out colliding/occupied tiles -
    // callers that need a single walkable spot should keep using
    // getClosestSpot() instead.
    getSortedTilesAround(x, y) {
        const nodes = this.getSpotsAround({ x: x, y: y }, 1);
        nodes.sort(function (a, b) {
            return a.d - b.d;
        });
        return nodes;
    }
}
