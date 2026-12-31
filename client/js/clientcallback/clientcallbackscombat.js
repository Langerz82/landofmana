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
            crit = Number(data[6]),
            // 1 = a weapon attack (not a DoT tick / trap)
            isAttack = Number(data[7]) === 1;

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

        this.changeBar(tEntity, 'hp', hp, hpMax, hpMod, crit);
        this.showBars(tEntity);

        // An attack that took no health missed.
        if (hpMod === 0 && isAttack)
            game.infoManager.addDamageInfo('miss', tEntity.x, tEntity.y - 15, 'health');

        // Another character attacked: it turns to its target and swings / draws, also for a miss,
        // but not for damage over time.
        if (isAttack && sEntity !== game.player && sEntity.hit) {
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
            luck: Number(data[3]),
            free: Number(data[4])
        };
        Types.Bars.forEach((bar, i) => {
            stats[bar] = Number(data[5 + i * 2]);
            stats[bar + 'Max'] = Number(data[6 + i * 2]);
        });

        Object.assign(game.player.stats, stats);
        game.statDialog.update();
        game.updateBars();
    };

    proto.showDamageInfo = function (entity, points, x, y, crit) {
        // No change in health: only the maximum changed (a level-up sends
        // several). A miss is onCharacterDamage()'s to show.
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

    // [id, then of each of Types.Bars: the amount, the maximum, the change]
    proto.onCharacterChangePoints = function (data) {
        const entity = game.getEntityById(Number(data[0]));
        if (!(entity instanceof Character)) return;

        Types.Bars.forEach((bar, i) => {
            const [value, max, change] = data.slice(1 + i * 3, 4 + i * 3).map(Number);
            this.changeBar(entity, bar, value, max, change);
        });
        this.showBars(entity);
    };

    // The server's own numbers, not our copy plus the change: ours misses
    // the changes we weren't sent, and a new maximum (a level-up), and once
    // it reached 0 a living character died on this screen. As the Godot
    // client does (combat_callbacks.gd change_bar).
    proto.changeBar = function (entity, bar, value, max, change, crit = 0) {
        const { stats } = entity;
        stats[bar + 'Max'] = max;
        stats[bar] = Utils.clamp(0, max, value);
        if (bar !== 'hp') return;

        this.showDamageInfo(entity, change, entity.x, entity.y, crit);
        if (stats.hp === 0 && !entity.isDying && !entity.isDead) entity.die();
        // Damage flashes the bar; a heal mustn't.
        if (change < 0 && entity === game.player && !entity.isDead && game.playerhurt_callback)
            game.playerhurt_callback();
    };

    // Draws the bars of a character that has them on the screen.
    proto.showBars = function (entity) {
        if (entity === game.player) {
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
