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

// Combat/stats: damage, level-up (player/attack/item), stat changes, health-change bookkeeping and
// floating damage numbers. Added to ClientCallbacks.prototype by clientcallbacks.js.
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

        // Another character attacked: it turns to its target and swings / draws. data[10] says
        // whether this was an attack, so misses show a swing and damage over time doesn't. Older
        // servers don't send it: guess from hpMod.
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

    // Level-up text over the player, and an alert (useralarm.js) -- as the Godot client does
    // (player_state_callbacks.gd on_level_up). Always shown: the server only sends this on a level
    // up, and by then WC_STAT has usually set p.level already.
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

    // `points` is the change in hp: negative is damage, positive a heal, which mustn't flash as
    // hurt.
    proto.applyPlayerHealthChange = function (player, points, crit) {
        if (!player || !(player instanceof Player) || player.isDead) return;

        const isHurt = points < 0;
        if (isHurt && game.playerhurt_callback) {
            game.playerhurt_callback();
        }

        game.updateBars();
    };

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
            // Only for the entity the target frame is showing: the target, or the one being
            // hovered. Another one's health would overwrite it.
            game.updatetarget_callback(entity);
        }
    };
}
