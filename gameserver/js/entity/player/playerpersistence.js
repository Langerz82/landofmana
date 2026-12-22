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

import { fromSavedPosition } from '../../map/mapgroup.js';
import Utils from '../../core/utils.js';
import { Types } from '../../core/common.js';
import SkillData from '../../data/skilldata.js';

// Split out of entity/player.js -- restoring a Player from the
// database-shaped `db_player` payload (map/position, sprites, exp, gold,
// stat-total validation, quest-log sanitization, skills, shortcuts) was
// almost a third of that file by itself, and every one of these steps is
// only ever called from fillPlayerInfo() below -- nothing external reaches
// _load*/_initDerivedStats directly (confirmed: zero external callers of
// any of them). fillPlayerInfo() itself does have one external caller
// (userhandler.js), so player.js keeps that one as a thin delegate; nothing
// else needed to change. Same constructor(entity) convention as the other
// entity/components/*.js files.
class PlayerPersistence {
    constructor(entity) {
        this.entity = entity;
    }

    _loadMapState(db_player) {
        const entity = this.entity;
        // Players come back where they were when they left -- or, if there is no
        // such place (a new character, a map that has been changed since), on the
        // start map. The saved position is the map's base index and a full-map
        // position (worldhandler.js, map/mapgroup.js toSavedPosition()), so it
        // still means the same spot after the map is split differently;
        // fromSavedPosition() finds the part holding it (and still reads older
        // saves: a part's own index and coordinates).
        // Stats loaded below can already send HP/EP changes to the player's map
        // (sendChangePoints), so it must be a real one.
        const world = entity.world;
        const saved = fromSavedPosition(world.maps, db_player.map[0], db_player.map[1], db_player.map[2]);
        entity.returnTo =
            saved && saved.map.isReady && saved.x > 0 && saved.y > 0 &&
            !saved.map.isCollidingPoint(saved.x, saved.y)
                ? saved
                : null;
        entity.map = entity.returnTo ? entity.returnTo.map : world.getStartMap();
        entity.mapIndex = entity.map.index;
        entity.x = entity.returnTo ? entity.returnTo.x : 0;
        entity.y = entity.returnTo ? entity.returnTo.y : 0;
        entity.orientation = parseInt(db_player.map[3]);
    }

    _loadSprites(db_player) {
        const entity = this.entity;
        if (db_player.sprites.length === 2) {
            db_player.sprites[2] = 151;
            db_player.sprites[3] = 50;
        }
        entity.sprites = Utils.ArrayParseInt(db_player.sprites);
        entity.colors = db_player.colors;
    }

    _loadExp(db_player) {
        const entity = this.entity;
        entity.stats.exp.base = parseInt(db_player.exps[0]);
        entity.stats.exp.attack = parseInt(db_player.exps[1]);
        entity.stats.exp.defense = parseInt(db_player.exps[2]);
        entity.stats.exp.move = parseInt(db_player.exps[3]);
        if (db_player.exps.length >= 8) {
            entity.stats.exp.sword = parseInt(db_player.exps[4]);
            entity.stats.exp.bow = parseInt(db_player.exps[5]);
            entity.stats.exp.hammer = parseInt(db_player.exps[6]);
            entity.stats.exp.axe = parseInt(db_player.exps[7]);
        } else {
            entity.stats.exp.sword = 0;
            entity.stats.exp.bow = 0;
            entity.stats.exp.hammer = 0;
            entity.stats.exp.axe = 0;
        }
        if (db_player.exps.length === 10) {
            entity.stats.exp.logging = parseInt(db_player.exps[8]);
            entity.stats.exp.mining = parseInt(db_player.exps[9]);
        } else {
            entity.stats.exp.logging = 0;
            entity.stats.exp.mining = 0;
        }

        entity.level = Types.getLevel(entity.stats.exp.base);
    }

    _loadGold(db_player) {
        const entity = this.entity;
        // Gold already arrives as numbers; parse anyway rather than trust the
        // payload.
        entity.items.gold[0] = parseInt(db_player.gold[0], 10) || 0;
        entity.items.gold[1] = parseInt(db_player.gold[1], 10) || 0;
    }

    _loadPStats(db_player) {
        const entity = this.entity;
        entity.pStats = Utils.ArrayParseInt(db_player.pStats);

        db_player.stats = Utils.ArrayParseInt(db_player.stats);

        // Check to make sure stats are correct for level (stat point rules:
        // Types.STAT_POINTS_LEVEL etc. in shared/js/gametypes.js).
        const isValidStats = function (lvl, stats) {
            const statTotal = stats.reduce(function (a, b) {
                return a + b;
            }, 0);
            return Types.statTotalForLevel(lvl) === statTotal;
        };

        // Stats saved under the old rules (levels 1-9 auto-assigned, free
        // points only from level 10) get reset to the current layout, giving
        // the player all their points back to assign. Most fail
        // isValidStats() anyway (the old rules gave more points per level),
        // but not all: energy is the sure sign. Players can't assign it
        // (playerhandler.js handleStatAdd()), so it's always exactly the
        // default for the level under the current rules -- the old rules
        // left it at 2 * level (up to 18).
        const isOldLayout = function (lvl, stats) {
            return stats[3] !== Types.defaultStatsForLevel(lvl)[3];
        };

        const lvl = parseInt(entity.level);
        let stats = db_player.stats;
        entity.statsResetNotice = false;
        if (!isValidStats(lvl, stats) || isOldLayout(lvl, stats)) {
            stats = Types.defaultStatsForLevel(lvl);
            // Told in chat once they're in the world (player.js
            // sendStatsResetNotice()). Saved with the rest of the player, so
            // it only happens once.
            entity.statsResetNotice = true;
        }
        entity.stats.attack = stats[0];
        entity.stats.defense = stats[1];
        entity.stats.health = stats[2];
        entity.stats.energy = stats[3];
        entity.stats.luck = stats[4];
        entity.stats.free = stats[5];
    }

    _loadQuests(db_player) {
        const entity = this.entity;
        // if quests old format create empty.
        // if quests new but id not a Number delete.
        if (
            Array.isArray(db_player.completeQuests) ||
            db_player.completeQuests == null
        ) {
            entity.quests.completeQuests = {};
        } else {
            for (const id in db_player.completeQuests) {
                if (!Number(id)) delete db_player.completeQuests[id];
            }
            entity.quests.completeQuests = db_player.completeQuests;
        }
    }

    _initDerivedStats() {
        const entity = this.entity;
        entity.setHpMax();
        entity.setEpMax();

        entity.resetBars();
        entity.setMoveRate(500);
    }

    _loadSkills(db_player) {
        const entity = this.entity;
        if (db_player.skills.length === 1) {
            for (let i = 0; i < SkillData.Skills.length; ++i)
                db_player.skills[i] = 0;
        }
        // Existing saves only hold the skills that existed when they were
        // made -- give any newer skills (e.g. Vampyrism) a starting XP of 0.
        for (let i = db_player.skills.length; i < SkillData.Skills.length; ++i)
            db_player.skills[i] = 0;
        entity.skillHandler.setSkills(entity, db_player.skills);
    }

    _loadShortcuts(db_player) {
        const entity = this.entity;
        // Needs to convert shortcut into optimum data structure while
        // remaining compatibiltity with old structures.
        if (Array.isArray(db_player.shortcuts)) {
            for (const shortcut of db_player.shortcuts) {
                if (shortcut[0] >= 6) continue;

                if (shortcut) entity.shortcuts[shortcut[0]] = shortcut;
            }
        } else {
            for (const sid in db_player.shortcuts) {
                if (sid >= 6) continue;

                const shortcut = db_player.shortcuts[sid];
                if (shortcut) entity.shortcuts[sid] = shortcut;
            }
        }
    }

    // TODO - Fill db_player variable assignments.
    fillPlayerInfo(db_player) {
        const entity = this.entity;
        this._loadMapState(db_player);
        this._loadSprites(db_player);
        this._loadExp(db_player);
        this._loadGold(db_player);

        entity.isDead = false;

        this._loadPStats(db_player);
        this._loadQuests(db_player);
        this._initDerivedStats();
        this._loadSkills(db_player);
        this._loadShortcuts(db_player);

        entity.nextAttackTime = 0;
    }
}

export default PlayerPersistence;
