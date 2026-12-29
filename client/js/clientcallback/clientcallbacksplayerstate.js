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

// Initial player-state deserialization from the server (onPlayerInfo, onPlayer -- the big handshake
// that populates stats/inventory/ bank/quests/achievements/skills/shortcuts on login or reconnect).
// Added to ClientCallbacks.prototype by clientcallbacks.js.
import { ItemRoom } from '../entity/item.js';
import AppearanceData from '../data/appearancedata.js';
import Quest from '../quest/quest.js';
import Achievement from '../quest/achievement.js';
import SkillHandler from '../skill/skillhandler.js';
import { game } from '../context.js';
import Types from '../../shared/js/gametypes.js';
import Utils from '../utils.js';

// Takes a list off the front of the message: how many records there are, then the
// `size` fields of each.
export function takeRecords(data, size) {
    const count = Math.max(0, parseInt(data.shift()) || 0);
    return Array.from({ length: count }, () => data.splice(0, size));
}

const takeItems = (data) => takeRecords(data, 6).map((fields) => new ItemRoom(...Utils.ArrayParseInt(fields)));

export function installClientCallbacksPlayerState(proto) {
    proto.onPlayerInfo = function (data) {
        game.statDialog.page.assign(data);
    };

    proto.onPlayer = function (data) {
        data.shift();
        data.shift();

        const p = game.player;

        p.id = Number(data.shift());
        game.playerId = p.id;
        p.name = data.shift();
        p.mapIndex = Number(data.shift());
        p.orientation = Types.Orientations.DOWN;
        ((p.x = Number(data.shift())), (p.y = Number(data.shift())));
        p.setPositionSpawn(p.x, p.y);

        p.setHpMax(Number(data.shift()));
        p.setEpMax(Number(data.shift()));

        p.stats.exp = {
            base: parseInt(data.shift()),
            attack: parseInt(data.shift()),
            defense: parseInt(data.shift()),
            move: parseInt(data.shift()),
            sword: parseInt(data.shift()),
            bow: parseInt(data.shift()),
            hammer: parseInt(data.shift()),
            axe: parseInt(data.shift()),
            logging: parseInt(data.shift()),
            mining: parseInt(data.shift())
        };

        p.level = Types.getLevel(p.stats.exp.base);

        p.colors = [];
        p.colors[0] = parseInt(data.shift());
        p.colors[1] = parseInt(data.shift());

        p.gold = [];
        p.gold[0] = parseInt(data.shift()); // inventory gold.
        p.gold[1] = parseInt(data.shift()); // bank gold.
        p.gems = parseInt(data.shift());

        game.inventoryDialog.setCurrency(p.gold[0], p.gems);
        game.bankHandler.setGold(p.gold[1]);

        p.setMoveRate(500);

        p.stats.attack = parseInt(data.shift());
        p.stats.defense = parseInt(data.shift());
        p.stats.health = parseInt(data.shift());
        p.stats.energy = parseInt(data.shift());
        p.stats.luck = parseInt(data.shift());
        p.stats.free = parseInt(data.shift());

        const equipment = takeItems(data);
        if (equipment.length > 0) game.equipmentHandler.setEquipment(equipment);

        const aid = parseInt(data.shift());
        const wid = parseInt(data.shift());

        const aSprite = game.sprites[AppearanceData[aid].sprite];
        const wSprite = game.sprites[AppearanceData[wid].sprite];

        p.setSprite(aSprite, 0);
        p.setSprite(wSprite, 1);

        const inventory = takeItems(data);
        if (inventory.length > 0) game.inventory.initInventory(inventory);
        p.setRange();

        const bank = takeItems(data);
        if (bank.length > 0) game.bankHandler.initBank(bank);

        p.quests = {};
        game.questReturn = {};
        game.story = null;
        // 14 fields per quest: 13 quest fields + the server-resolved quest text (URI-encoded
        // JSON, decoded in Quest.setText()).
        for (const quest of takeRecords(data, 14)) p.quests[quest[0]] = new Quest(quest);

        p.achievements = takeRecords(data, 7).map((fields) => new Achievement(fields));
        if (p.achievements.length > 0) game.achievementHandler.achievementReloadLog();

        p.skillHandler = new SkillHandler(game);

        const skillCount = parseInt(data.shift());
        const skillExps = Utils.ArrayParseInt(data.splice(0, skillCount));
        p.setSkills(skillExps);
        game.skillDialog.page.setSkills(skillExps);

        const shortcuts = takeRecords(data, 3).map(Utils.ArrayParseInt);
        if (shortcuts.length > 0) game.shortcuts.installAll(shortcuts);

        game.onPlayerLoad(p);
    };
}
