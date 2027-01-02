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
    proto.onCharacterDamage = function (hit) {
        const { orientation, change: hpMod, hp, hpMax, crit } = hit;
        const sEntity = game.getEntityById(hit.source),
            tEntity = game.getEntityById(hit.target),
            isAttack = hit.isAttack === 1; // a weapon attack (not a DoT tick / trap)

        // The attacker may be unknown here: a poison goes on after the player who cast it
        // has died, left or walked out of sight. It counts all the same.
        if (!tEntity) return;

        // Another player's bow attack: draw its arrow (ours was drawn when we
        // attacked, gameinteractioncombat.js).
        if (
            isAttack &&
            sEntity &&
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
        if (isAttack && sEntity && sEntity !== game.player && sEntity.hit) {
            // The server's orientation is the attacker's own facing; if it
            // doesn't face the target (stale, or an older client), turn it to.
            if (sEntity.setOrientation) sEntity.setOrientation(orientation);
            if (sEntity.isFacingEntity && !sEntity.isFacingEntity(tEntity))
                sEntity.lookAtEntity(tEntity);
            sEntity.hit(sEntity.orientation);
        }

        if (sEntity && sEntity === game.player) // sanity
        {
            sEntity.attackTime = game.currentTime;
        }
    };

    proto.onPlayerStat = function ({ stat: statType, value: statValue, change: statChange }) {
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

    proto.onPlayerLevelUp = function ({ type, level, exp }) {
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
        if (p.stats.exp && p.stats.exp.hasOwnProperty(type)) {
            p.stats.exp[type] = exp;
        }
    };

    // An equipped item levelled up (gameserver items/equipment.js). Named like the Godot client: "<item> +N".
    proto.onPlayerItemLevelUp = function ({ slot, level }) {
        const eh = game.equipmentHandler;
        const item = eh && eh.rooms ? eh.rooms[slot] : null;
        let name = item && item.itemKind >= 0 ? ItemTypes.getName(item.itemKind) : '';
        if (!name) name = eh && slot === eh.weaponSlot ? 'Weapon' : 'Armor';
        levelInfo('liu' + game.player.id + '_' + slot + '_' + level, name + ' +' + level, 3500, 'minorLevelUp');
        levelAlarm(name + ' is now +' + level);
    };

    proto.onStatInfo = function ({ bars, ...stats }) {
        Types.Bars.forEach((bar, i) => {
            stats[bar] = bars[i * 2];
            stats[bar + 'Max'] = bars[i * 2 + 1];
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

    proto.onCharacterChangePoints = function ({ id, bars }) {
        const entity = game.getEntityById(id);
        if (!(entity instanceof Character)) return;

        Types.Bars.forEach((bar, i) => {
            const [value, max, change] = bars.slice(i * 3, i * 3 + 3);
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
