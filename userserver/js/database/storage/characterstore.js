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
    shortcutsCodec
} from '../storageformat.js';

// One stored character field, decoded / encoded (storageformat.js).
const readPlayerField = (field, raw) => PLAYER_FIELD_CODECS[field].read(raw);
const writePlayerField = (field, value) => PLAYER_FIELD_CODECS[field].write(value);

export default class CharacterStore {
    // --- names: the "playerNames" set of every character.
    hasPlayerName(name, callback) {
        this.db.setHas('playerNames', null, name, callback);
    }

    listPlayerNames(callback) {
        this.db.setMembers('playerNames', null, callback);
    }

    // Short-lived claim on a new character name while it is being created
    // (case-insensitive). callback(name, ok, err).
    reservePlayerNameLock(name, ttlSeconds, callback) {
        this.db.setValue(
            'playerNameLock',
            name.toLowerCase(),
            '1',
            { onlyIfNew: true, ttlMs: ttlSeconds * 1000 },
            (err, stored) => {
                if (callback) callback(name, !err && !!stored, err);
            }
        );
    }

    releasePlayerNameLock(name) {
        this.db.remove('playerNameLock', name.toLowerCase());
    }

    // --- character records ("player")
    deletePlayerRecord(playerName, callback) {
        this.db.batch(
            [
                ['remove', 'player', playerName],
                ['setRemove', 'playerNames', null, playerName]
            ],
            (err) => {
                if (callback) callback(playerName, !err, err);
            }
        );
    }

    // The character-select summary: callback(playerName, err, [name, map,
    // exps, colors, sprites]) -- all but the name decoded.
    getPlayerSummaryFields(playerName, callback) {
        const fields = ['name', 'map', 'exps', 'colors', 'sprites'];
        this.db.getFields('player', playerName, fields, (err, reply) => {
            if (Array.isArray(reply)) {
                reply = reply.map((v, i) => (i === 0 ? v : readPlayerField(fields[i], v)));
            }
            if (callback) callback(playerName, err, reply);
        });
    }

    // The character record for a gameserver load, decoded, with the staged
    // "goldoffline" credit taken out (cleared) and the account's bank gold.
    // callback(playerName, data) or callback(playerName, null) on an error.
    readPlayerInfo(username, playerName, callback) {
        this.db.deleteFields('player', playerName, ['skillSlots']);

        this.db.batch(
            [
                ['getFields', 'player', playerName, ['name', 'map', 'stats', 'exps', 'gold_0']],
                ['getField', 'user', username, 'bank_gold'],
                ['takeField', 'player', playerName, 'goldoffline'],
                ['getFields', 'player', playerName, ['skills', 'pStats', 'sprites', 'colors', 'shortcuts', 'completeQuests', 'daily']]
            ],
            (err, raw) => {
                if (err || !Array.isArray(raw)) {
                    console.error('readPlayerInfo ' + playerName + ': ' + err);
                    if (callback) callback(playerName, null);
                    return;
                }
                const [[name, map, stats, exps, gold0], bankGold, goldOffline, [skills, pStats, sprites, colors, shortcuts, completeQuests, daily]] = raw;
                const result = {
                    name,
                    map: readPlayerField('map', map),
                    stats: readPlayerField('stats', stats),
                    exps: readPlayerField('exps', exps),
                    gold: gold0,
                    bankGold: bankGold,
                    skills: readPlayerField('skills', skills),
                    pStats: readPlayerField('pStats', pStats),
                    sprites: readPlayerField('sprites', sprites),
                    colors: readPlayerField('colors', colors),
                    shortcuts: shortcutsCodec.read(shortcuts),
                    completeQuests: completeQuestsCodec.read(completeQuests),
                    // null: none saved -- the gameserver starts a new day
                    daily: dailyCodec.read(daily),
                    goldOffline
                };
                if (callback) callback(playerName, result);
            }
        );
    }

    // A whole character save, in one batch (logic/characterlogic.js savePlayer()).
    // sharedBank: the bank goes to the account rather than the character.
    // callback(err).
    writePlayerSave(username, playerName, data, sharedBank, callback) {
        const [account, info, quests, achievements, inventory, bank, equipment] = data;
        const [gems, looks, bankGold] = account;
        const bankText = itemsCodec.write(bank);
        this.db.batch(
            [
                ['setAdd', 'usernames', null, username],
                ['setFields', 'user', username, {
                    gems,
                    [appearancesField]: appearancesCodec.encode(looks),
                    bank_gold: bankGold,
                    ...(sharedBank ? { bank: bankText } : {})
                }],
                ['deleteFields', 'user', username, [legacyLooksField]],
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
                    newquests: writePlayerField('newquests', quests),
                    achievements: writePlayerField('achievements', achievements),
                    inventory: writePlayerField('inventory', inventory),
                    equipment: writePlayerField('equipment', equipment),
                    ...(sharedBank ? {} : { bank: bankText })
                }]
            ],
            (err) => callback(err || null)
        );
    }

    readPlayerGold(playerName, type, callback) {
        this.db.getField('player', playerName, 'gold_' + type, callback);
    }

    writePlayerGold(playerName, type, value, callback) {
        this.db.setFields('player', playerName, { ['gold_' + type]: value }, callback);
    }

    // Staged gold credit (an auction sale while the seller was away), folded
    // into gold_0 at the next load (loadPlayerInfo()): one atomic increment
    // of "goldoffline", left unclamped -- it's a delta, not a balance.
    addPlayerGoldOffline(playerName, goldAmount) {
        console.info('addPlayerGoldOffline: ' + playerName + ' ' + goldAmount);
        // FIX: for a character deleted meanwhile this made a new record, and the
        // next character of that name got the gold.
        this.db.exists('player', playerName, (err, exists) => {
            if (!err && !exists) {
                console.warn('addPlayerGoldOffline: no character ' + playerName + ' (deleted?)');
                return;
            }
            this.db.incrementField('player', playerName, 'goldoffline', goldAmount, (err2) => {
                if (err2) console.warn('addPlayerGoldOffline: save error, ' + JSON.stringify(err2));
            });
        });
    }

    // Inventory (storeType "inventory") or equipment ("equipment").
    // callback(playerName, items), or null on an error (an empty list would
    // be saved back over the real items).
    loadItems(playerName, type, storeType, callback) {
        this.db.getField('player', playerName, storeType, (err, data) => {
            if (err) {
                console.error('loadItems p:' + playerName + ' ' + storeType + ': ' + err);
                if (callback) callback(playerName, null);
                return;
            }
            if (!data || data === '') data = '[]';
            if (callback) callback(playerName, readPlayerField(storeType, data));
        });
    }

    // callback(playerName, quests), or null on an error.
    loadQuests(playerName, callback) {
        this.db.getField('player', playerName, 'newquests', (err, data) => {
            if (err) {
                console.error('loadQuests p:' + playerName + ': ' + err);
                if (callback) callback(playerName, null);
                return;
            }
            if (!data || data === '') data = '[]';
            if (callback) callback(playerName, readPlayerField('newquests', data));
        });
    }

    // callback(playerName, achievements), or null on an error.
    loadAchievements(playerName, callback) {
        this.db.getField('player', playerName, 'achievements', (err, data) => {
            if (err) {
                console.error('loadAchievements p:' + playerName + ': ' + err);
                if (callback) callback(playerName, null);
                return;
            }
            if (callback) callback(playerName, readPlayerField('achievements', data));
        });
    }

    // callback(err, items) -- [] when the character has none.
    readCharacterBank(playerName, callback) {
        this.db.getField('player', playerName, 'bank', (err, data) => {
            if (err) return callback(err);
            callback(null, itemsCodec.read(data));
        });
    }

    // --- ranking stats: callback(err, [[name, exps list, pStats list,
    // achievements ([{ index, total }])], ...])
    // for every character with a record. Read in batches of 500 so one huge
    // batch doesn't hold the database for the whole player base at once.
    readPlayerRankStats(callback) {
        const BATCH = 500;
        this.db.setMembers('playerNames', null, (err, names) => {
            if (err || !Array.isArray(names)) return callback(err || new Error('no character list'));
            const entries = [];
            const next = (start) => {
                if (start >= names.length) return callback(null, entries);
                const batch = names.slice(start, start + BATCH);
                const calls = [];
                for (const name of batch) {
                    calls.push(['getField', 'player', name, 'exps']);
                    calls.push(['getField', 'player', name, 'pStats']);
                    calls.push(['getField', 'player', name, 'achievements']);
                }
                this.db.batch(calls, (err2, replies) => {
                    if (err2 || !Array.isArray(replies)) return callback(err2 || new Error('no replies'));
                    for (let i = 0; i < batch.length; ++i) {
                        const exps = replies[i * 3];
                        if (exps === null || typeof exps === 'undefined') continue; // no record
                        let achievements = [];
                        try {
                            achievements = readPlayerField('achievements', replies[i * 3 + 2]);
                        } catch (e) {
                            achievements = []; // unreadable: no achievement rankings for this one
                        }
                        entries.push([
                            batch[i],
                            expsCodec.toArray(exps) || [],
                            pStatsCodec.toArray(replies[i * 3 + 1]) || [],
                            achievements
                        ]);
                    }
                    next(start + BATCH);
                });
            };
            next(0);
        });
    }
}
