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

// Mixin extracted from clientcallbacks.js: Combat/stats: damage, level-up (player/attack/item), stat changes, health-change bookkeeping and floating damage numbers.
// Applied onto ClientCallbacks.prototype via install*(...) call in clientcallbacks.js; not a standalone class.
import HoveringInfo from '../renderer/hoveringinfo.js';
import Character from '../entity/character/character.js';
import Player from '../entity/player/player.js';
import { game } from '../context.js';
import Types from '../../shared/js/gametypes.js';
import ItemTypes from '../../shared/js/itemtypes.js';
import Utils from '../utils.js';
import lang from '../data/langdata.js';

export function installClientCallbacksCombat(proto) {
    proto.onCharacterDamage = function (data) {
        // FIX: `data.parseInt();` called the old Array.prototype.parseInt
        // monkey-patch (since removed) without capturing its return value
        // -- it was a no-op even when the method existed, since every
        // field below is already explicitly wrapped in Number(). Removed
        // rather than converted to Utils.ArrayParseInt(), since keeping a
        // discarded-result call around is just dead code.
        const sEntity = game.getEntityById(Number(data[0])),
            tEntity = game.getEntityById(Number(data[1])),
            orientation = Number(data[2]),
            hpMod = Number(data[3]),
            hp = Number(data[4]),
            hpMax = Number(data[5]),
            epMod = Number(data[6]),
            ep = Number(data[7]),
            epMax = Number(data[8]),
            crit = data[9] === 1,
            // 1 = a weapon attack (not a DoT tick / trap)
            isAttack = Number(data[10]) === 1;

        if (!sEntity || !tEntity) return;

        // Another player's bow attack: draw its arrow (ours was drawn when we
        // attacked, gameinteractioncombat.js).
        if (
            isAttack &&
            sEntity !== game.player &&
            sEntity.shootsArrows &&
            sEntity.shootsArrows() &&
            game.renderer &&
            game.renderer.skillFx
        )
            game.renderer.skillFx.shootArrow(sEntity, tEntity);

        this.onCharacterChangePoints([
            tEntity.id,
            hp,
            hpMax,
            hpMod,
            ep,
            epMax,
            epMod,
            crit
        ]);

        // An attack that took no health missed. (Older servers don't send
        // data[10].)
        if (hpMod === 0 && (isAttack || data.length <= 10))
            game.infoManager.addDamageInfo('miss', tEntity.x, tEntity.y - 15, 'health');

        // Another character attacked: it turns to its target and swings /
        // draws. data[10] says whether this was an attack; it used to be
        // guessed from hpMod < 0, so misses showed no swing (a bow user stood
        // still while its arrow flew) and DoT ticks made the caster swing
        // every 2 seconds. Older servers don't send data[10]: keep the old
        // guess for them.
        const attacked = data.length > 10 ? isAttack : hpMod < 0;
        if (attacked && sEntity !== game.player && sEntity.hit) {
            // The server's orientation is the attacker's own facing; if it
            // doesn't face the target (stale, or an older client), turn it to.
            if (sEntity.setOrientation) sEntity.setOrientation(orientation);
            if (sEntity.isFacingEntity && !sEntity.isFacingEntity(tEntity))
                sEntity.lookAtEntity(tEntity);
            sEntity.hit(sEntity.orientation);
        }

        if (game.player === sEntity) // sanity
        {
            sEntity.attackTime = game.currentTime;
        }
    };

    proto.onPlayerStat = function (data) {
        const statType = data[0];
        const statValue = Number(data[1]);
        const statChange = Number(data[2]);
        const p = game.player;

        Utils.setValueByPath(p.stats, statType, statValue);
        if (statType === 'exp.base') // exp.base
        {
            p.level = Types.getLevel(statValue);
            if (statChange > 0) {
                game.infoManager.addDamageInfo(
                    '+' + statChange + ' exp',
                    p.x,
                    p.y,
                    'experience',
                    3000
                );
            }
            game.updateExpBar();
        }
    };

    // Level-up text over the player, and an alert (useralarm.js) -- as the
    // Godot client does (player_state_callbacks.gd on_level_up). Always shown: the server only
    // sends this on a level up, and WC_STAT exp.base usually sets p.level
    // first, which used to hide the "Level N" text.
    const capitalize = (t) => String(t).charAt(0).toUpperCase() + String(t).slice(1);

    const levelInfo = function (id, text, ms, kind) {
        const p = game.player;
        game.infoManager.addInfo(new HoveringInfo(id, text, p.x, p.y, ms, kind));
    };

    const levelAlarm = function (text, icon) {
        game.userAlarm.alert('Level Up!', text, 'levelup', 0, icon);
    };
    proto.levelAlarm = levelAlarm;
    proto.levelInfo = levelInfo;

    proto.onPlayerLevelUp = function (data) {
        const type = String(data[0]);
        const level = Number(data[1]);
        const exp = Number(data[2]);
        const p = game.player;
        const id = p.id;

        if (type === 'base') {
            levelInfo('lu' + id + '_' + level, 'Level ' + level, 5000, 'levelUp');
            // lang.json LEVELUP_STRONGER ("You reached level {0} and have
            // grown stronger!"). Same in the Godot client (world.gd).
            const msg = lang.data['LEVELUP_STRONGER'];
            levelAlarm(
                msg
                    ? msg.format([level])
                    : 'You reached level ' + level + ' and have grown stronger!'
            );
            p.level = level;
            return;
        }
        levelInfo('l' + type + 'u' + id + '_' + level, capitalize(type) + ' Level ' + level, 3500, 'minorLevelUp');
        levelAlarm(capitalize(type) + ' level ' + level);
        if (p.stats.exp && p.stats.exp.hasOwnProperty(type) && !isNaN(exp)) {
            p.stats.exp[type] = exp;
        }
    };

    // [equipment slot, item level, item exp]: an equipped item levelled up
    // (gameserver items/equipment.js). Named like the Godot client: "<item> +N".
    proto.onPlayerItemLevelUp = function (data) {
        const slot = Number(data[0]);
        const level = Number(data[1]);
        const eh = game.equipmentHandler;
        const item = eh && eh.rooms ? eh.rooms[slot] : null;
        let name = item && item.itemKind >= 0 ? ItemTypes.getName(item.itemKind) : '';
        if (!name) name = eh && slot === eh.weaponSlot ? 'Weapon' : 'Armor';
        levelInfo('liu' + game.player.id + '_' + slot + '_' + level, name + ' +' + level, 3500, 'minorLevelUp');
        levelAlarm(name + ' is now +' + level);
    };

    proto.onStatInfo = function (data) {
        const stats = {
            attack: Number(data[0]),
            defense: Number(data[1]),
            health: Number(data[2]),
            energy: Number(data[3]),
            luck: Number(data[4]),
            free: Number(data[5]),
            hp: Number(data[6]),
            hpMax: Number(data[7]),
            ep: Number(data[8]),
            epMax: Number(data[9])
        };

        Object.assign(game.player.stats, stats);
        game.statDialog.update();
        game.updateBars();
    };

    // FIX (maintainability): was a shared inner closure (`const onPlayerChangeHealth =
    // function(player, points, crit) {...}`) only reachable from the onCharacterChangePoints
    // handler below; moved to a method and renamed from `onPlayerChangeHealth` to
    // `applyPlayerHealthChange` to avoid reading like a registered server-message handler -
    // every other `onXxx` method in this class is one, and this isn't. Body unchanged.
    // FIX: `isHurt` was `points <= player.stats.hp` -- comparing the raw
    // change-in-hp delta (positive for heals/regen, negative for damage,
    // same convention showDamageInfo() below uses via `points < 0`) against
    // the player's *post-change* hp. Since onCharacterChangePoints() sets
    // player.stats.hp before this runs, it is already the
    // new value -- so `points <= player.stats.hp` was true for virtually
    // any normal heal or damage tick, not just damage, firing the "hurt"
    // flash (game.playerhurt_callback -> blinkHealth(), app/hud/playerbars.js) on
    // regen/heals too. The dead `isRegen` local (computed but never read)
    // was already the right idea, just not wired to `isHurt` -- a heal/
    // regen is exactly the case that should NOT trigger the hurt flash.
    proto.applyPlayerHealthChange = function (player, points, crit) {
        if (!player || !(player instanceof Player) || player.isDead) return;

        const isHurt = points < 0;
        if (isHurt && game.playerhurt_callback) {
            game.playerhurt_callback();
        }

        game.updateBars();
    };

    // FIX (maintainability): was a shared inner closure only reachable from the
    // onCharacterChangePoints handler below; moved to a method. Body unchanged.
    proto.showDamageInfo = function (entity, points, x, y, crit) {
        // No change in health: only energy or the maximums changed (a level-up
        // sends several). A miss is onCharacterDamage()'s to show.
        if (points === 0) return;

        if (points < 0) {
            if (crit > 0) {
                game.infoManager.addDamageInfo(
                    -points,
                    x,
                    y - 15,
                    'crit',
                    1500,
                    crit
                );
            } else {
                game.infoManager.addDamageInfo(-points, x, y - 15, 'inflicted');
            }
            if (game.camera.isVisible(entity))
                game.audioManager.playSound('hurt');
        } else {
            game.infoManager.addDamageInfo(points, x, y - 15, 'healed');
        }
    };

    proto.onCharacterChangePoints = function (data) {
        const id = Number(data[0]);
        const hp = Number(data[1]);
        const hpMax = Number(data[2]);
        const hpMod = Number(data[3]);
        const ep = Number(data[4]);
        const epMax = Number(data[5]);
        // data[6]: the change in energy
        const crit = Number(data[7]) || 0;

        if (id <= 0) return;

        const entity = game.getEntityById(id);
        if (!(entity instanceof Character)) return;

        this.showDamageInfo(entity, hpMod, entity.x, entity.y, crit);

        // The server's own numbers, not our copy plus the change: ours misses
        // the changes we weren't sent, and a new maximum (a level-up), and once
        // it reached 0 a living character died on this screen. As the Godot
        // client does (combat_callbacks.gd on_change_points).
        const { stats } = entity;
        stats.hpMax = hpMax;
        stats.epMax = epMax;
        stats.hp = Utils.clamp(0, hpMax, hp);
        stats.ep = Utils.clamp(0, epMax, ep);
        if (stats.hp === 0 && !entity.isDying && !entity.isDead) entity.die();

        if (entity === game.player) {
            if (hpMod !== 0) {
                game.playerhp_callback(hp, hpMax);
                this.applyPlayerHealthChange(entity, hpMod);
            }
            game.updateBars();
        } else if (
            entity === game.player.target ||
            entity === game.player.inspecting
        ) {
            // FIX: was calling game.updatetarget_callback(entity)
            // unconditionally for ANY entity whose hp/ep changed, not just
            // whichever entity is actually shown in the target/hover-info GUI
            // window right now (game.player.target when a real target is
            // set, game.player.inspecting while hovering-previewing one --
            // see charactertargeting.js/gamecursor.js's movecursor()).
            // updatetarget_callback (app/hud/targetframe.js) unconditionally
            // overwrites the target frame's health with `entity`'s
            // stats -- so any other mob taking damage/healing anywhere on
            // screen would clobber the health bar with ITS hp, out from
            // under whatever was actually being displayed. Concretely: kill
            // your target, then hover a different entity -- showTarget()
            // correctly sets the name AND health bar for the new entity once,
            // but a later change-points packet for the now-dead former
            // target (e.g. its death packet, hp: 0) would still reach here
            // and overwrite the health bar back to the dead entity's stats,
            // while the name stayed showing the newly hovered entity -- the
            // two visibly went out of sync. Only forward the update when the
            // changed entity is the one currently on display.
            game.updatetarget_callback(entity);
        }
    };
}
