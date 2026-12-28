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

// Character storage for DatabaseLogic: the "playerNames" set and the "player"
// records. Mixed into DatabaseLogic.prototype by ../databaselogic.js.

import {
    PLAYER_FIELD_CODECS,
    appearancesCodec,
    appearancesField,
    legacyLooksField,
    completeQuestsCodec,
    dailyCodec,
    expsCodec,
    itemsCodec,
    pStatsCodec,
    shortcutsCodec,
    tutorialTipsCodec
} from '../storageformat.js';
import { keepIfLost } from '../failedsaves.js';

// One stored character field, decoded / encoded (storageformat.js).
const readPlayerField = (field, raw) => PLAYER_FIELD_CODECS[field].read(raw);
const writePlayerField = (field, value) => PLAYER_FIELD_CODECS[field].write(value);

const RANK_STATS_BATCH = 500;

export default class CharacterStore {
    // --- names: the "playerNames" set of every character.
    hasPlayerName(name) {
        return this.db.setHas('playerNames', null, name);
    }

    listPlayerNames() {
        return this.db.setMembers('playerNames', null);
    }

    // Short-lived claim on a new character name while it is being created
    // (case-insensitive): false if somebody else has it.
    reservePlayerNameLock(name, ttlSeconds) {
        return this.db.setValue('playerNameLock', name.toLowerCase(), '1', {
            onlyIfNew: true,
            ttlMs: ttlSeconds * 1000
        });
    }

    releasePlayerNameLock(name) {
        return this.db.remove('playerNameLock', name.toLowerCase());
    }

    // --- character records ("player")
    // For the character-select summary: { name, map, exps, colors, sprites },
    // or null when there is no such character.
    async getPlayerSummaryFields(playerName) {
        const fields = ['map', 'exps', 'colors', 'sprites'];
        const [name, ...raw] = await this.db.getFields('player', playerName, ['name', ...fields]);
        if (!name) return null;
        return { name, ...Object.fromEntries(fields.map((f, i) => [f, readPlayerField(f, raw[i])])) };
    }

    // The character record for a gameserver load, decoded, with the staged
    // "goldoffline" credit and the account's bank gold.
    async readPlayerInfo(username, playerName) {
        const [, [name, map, stats, exps, gold], bankGold, goldOffline, rest] = await this.db.batch([
            ['deleteFields', 'player', playerName, ['skillSlots']], // no longer used
            ['getFields', 'player', playerName, ['name', 'map', 'stats', 'exps', 'gold_0']],
            ['getField', 'user', username, 'bank_gold'],
            ['getField', 'player', playerName, 'goldoffline'],
            ['getFields', 'player', playerName, ['skills', 'pStats', 'sprites', 'colors', 'shortcuts', 'completeQuests', 'daily', 'tutorialTips']]
        ]);
        const [skills, pStats, sprites, colors, shortcuts, completeQuests, daily, tutorialTips] = rest;
        return {
            name,
            map: readPlayerField('map', map),
            stats: readPlayerField('stats', stats),
            exps: readPlayerField('exps', exps),
            gold,
            bankGold,
            skills: readPlayerField('skills', skills),
            pStats: readPlayerField('pStats', pStats),
            sprites: readPlayerField('sprites', sprites),
            colors: readPlayerField('colors', colors),
            shortcuts: shortcutsCodec.read(shortcuts),
            completeQuests: completeQuestsCodec.read(completeQuests),
            // null: none saved -- the gameserver starts a new day
            daily: dailyCodec.read(daily),
            // Always there, [] when none are saved: it tells the gameserver that
            // this userserver takes them in a save (playerpersistence.js).
            tutorialTips: tutorialTipsCodec.read(tutorialTips) || [],
            goldOffline
        };
    }

    // A whole character save, in one batch (logic/characterlogic.js savePlayer()).
    // sharedBank: the bank goes to the account rather than the character.
    async writePlayerSave(username, playerName, data, sharedBank) {
        const bank = { bank: itemsCodec.write(data[5]) };
        await this.db.batch([
            ...this._accountSaveCalls(username, data),
            ...this._characterSaveCalls(playerName, data),
            sharedBank ? ['setFields', 'user', username, bank] : ['setFields', 'player', playerName, bank]
        ]);
    }

    // The same save, for keepIfLost(). Which bank is in use, and whether the
    // character is on the account's list yet, is seen when it is run: with the
    // database out of reach nobody knows.
    playerSaveToKeep(username, playerName, data) {
        return {
            logic: () => [
                ['savePlayer', username, playerName, data],
                ['createPlayerNameInUser', username, playerName]
            ],
            parts: [
                {
                    name: 'account ' + username,
                    stored: () => [
                        ...this._accountSaveCalls(username, data),
                        ['setFieldWhereItIs', ['user', username], ['player', playerName], 'bank', itemsCodec.write(data[5])]
                    ]
                },
                {
                    name: 'character ' + playerName,
                    stored: () => [
                        ...this._characterSaveCalls(playerName, data),
                        ['addToListField', 'user', username, 'players', playerName]
                    ]
                }
            ]
        };
    }

    _accountSaveCalls(username, [[gems, looks, bankGold]]) {
        return [
            ['setAdd', 'usernames', null, username],
            ['setFields', 'user', username, {
                gems,
                [appearancesField]: appearancesCodec.encode(looks),
                bank_gold: bankGold
            }],
            ['deleteFields', 'user', username, [legacyLooksField]]
        ];
    }

    _characterSaveCalls(playerName, [, info, quests, achievements, inventory, , equipment]) {
        return [
            ['setAdd', 'playerNames', null, info.name],
            ['setFields', 'player', playerName, {
                name: info.name,
                map: writePlayerField('map', info.map),
                stats: writePlayerField('stats', info.stats),
                exps: writePlayerField('exps', info.exps),
                gold_0: info.gold,
                skills: writePlayerField('skills', info.skills),
                pStats: writePlayerField('pStats', info.pStats),
                sprites: writePlayerField('sprites', info.sprites),
                colors: writePlayerField('colors', info.colors),
                shortcuts: shortcutsCodec.write(info.shortcuts),
                completeQuests: completeQuestsCodec.write(info.completeQuests),
                // Daily tasks (gameserver world/dailytasks.js); an older
                // gameserver sends none -- keep what is stored then.
                ...(info.daily ? { daily: dailyCodec.write(info.daily) } : {}),
                // Tutorial tips seen: the same.
                ...(info.tutorialTips ? { tutorialTips: tutorialTipsCodec.write(info.tutorialTips) } : {}),
                newquests: writePlayerField('newquests', quests),
                achievements: writePlayerField('achievements', achievements),
                inventory: writePlayerField('inventory', inventory),
                equipment: writePlayerField('equipment', equipment)
            }]
        ];
    }

    readPlayerGold(playerName, type) {
        return this.db.getField('player', playerName, 'gold_' + type);
    }

    writePlayerGold(playerName, type, value) {
        return this.db.setFields('player', playerName, { ['gold_' + type]: value });
    }

    // `credit` of the staged gold is in the carried `gold` now: both or neither.
    // (Taken off, not cleared: more may have been staged since it was read.)
    moveOfflineGold(playerName, gold, credit) {
        return this.db.batch([
            ['setFields', 'player', playerName, { gold_0: gold }],
            ['incrementField', 'player', playerName, 'goldoffline', -credit]
        ]);
    }

    // Staged gold credit (an auction sale while the seller was away), folded
    // into gold_0 at the next load (loadPlayerInfo()): one atomic increment
    // of "goldoffline", left unclamped -- it's a delta, not a balance.
    // False if there is no such character.
    async addPlayerGoldOffline(playerName, goldAmount) {
        console.info('addPlayerGoldOffline: ' + playerName + ' ' + goldAmount);
        const stored = () => [['incrementField', 'player', playerName, 'goldoffline', goldAmount]];
        const save = {
            logic: () => [['addPlayerGoldOffline', playerName, goldAmount]],
            parts: [{ name: 'gold for ' + playerName, stored }],
            once: true
        };
        return keepIfLost([save], () => this._stagePlayerGold(playerName, goldAmount));
    }

    async _stagePlayerGold(playerName, goldAmount) {
        // Not for a character deleted meanwhile: it would make a new record, and
        // the next character of that name would get the gold. (If that can't be
        // checked, the credit is still tried.)
        const exists = await this.db.exists('player', playerName).catch(() => true);
        if (!exists) {
            console.warn('addPlayerGoldOffline: no character ' + playerName + ' (deleted?)');
            return false;
        }
        await this.db.incrementField('player', playerName, 'goldoffline', goldAmount);
        return true;
    }

    // The items in `field`: "inventory" or "equipment".
    async loadItems(playerName, field) {
        return readPlayerField(field, (await this.db.getField('player', playerName, field)) || '[]');
    }

    async loadQuests(playerName) {
        return readPlayerField('newquests', (await this.db.getField('player', playerName, 'newquests')) || '[]');
    }

    async loadAchievements(playerName) {
        return readPlayerField('achievements', await this.db.getField('player', playerName, 'achievements'));
    }

    // [] when the character has none.
    async readCharacterBank(playerName) {
        return itemsCodec.read(await this.db.getField('player', playerName, 'bank'));
    }

    // --- ranking stats: [[name, exps list, pStats list, achievements
    // ([{ index, total }])], ...] for every character with a record. Read in
    // batches so one huge batch doesn't hold the database for the whole player
    // base at once.
    async readPlayerRankStats() {
        const names = await this.db.setMembers('playerNames', null);
        const entries = [];
        for (let start = 0; start < names.length; start += RANK_STATS_BATCH) {
            const batch = names.slice(start, start + RANK_STATS_BATCH);
            const records = await this.db.batch(
                batch.map((name) => ['getFields', 'player', name, ['exps', 'pStats', 'achievements']])
            );
            records.forEach(([exps, pStats, rawAchievements], i) => {
                if (exps === null || exps === undefined) return; // no record
                let achievements = [];
                try {
                    achievements = readPlayerField('achievements', rawAchievements);
                } catch (e) {
                    achievements = []; // unreadable: no achievement rankings for this one
                }
                entries.push([
                    batch[i],
                    expsCodec.toArray(exps) || [],
                    pStatsCodec.toArray(pStats) || [],
                    achievements
                ]);
            });
        }
        return entries;
    }
}
