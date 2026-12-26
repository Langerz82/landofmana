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

// Player rankings. Every REFRESH_MS the userserver reads every player's
// [name, exp, pk, pd] from the database (DBLogic.loadLeaderboardData) and
// pushes the list to each connected gameserver as UW_LEADERBOARD. The
// gameserver sorts it and answers its clients' requests from that copy
// (gameserver/js/world/leaderboard.js), so a player opening the RANKINGS
// window never touches the database.
//
// Online players' numbers are as of their last save, so rankings can lag a
// live session by up to one save interval plus REFRESH_MS.
//
// PUBLIC FILE: when config.json sets "leaderboard_file" (a path inside the
// web server's document root, e.g. "/var/www/html/play/leader.json"), each
// refresh also writes the top "leaderboard_file_top" (default 100) players
// per category there as JSON, so the rankings can be viewed without logging
// in (client/leaderboard.html reads it). Blank or missing = no file.
//   { "updated": "<ISO time>", "players": <ranked player count>,
//     "categories": { "xp": [[name, level], ...], "pk": [...], "pd": [...],
//                     "pkd": [...] } }
// The file is written to a temp file first and renamed over the old one, so
// the web server never serves a half-written file.


import fs from 'fs';
import path from 'path';
import UserMessages from '../net/usermessage.js';
import { rankLeaderboard } from '../../shared/js/leaderboardrank.js';
import LangJson from '../../shared/data/lang.json' with { type: 'json' };
import { DBLogic, worldHandlers, MainConfig } from '../core/context.js';

const REFRESH_MS = 5 * 60 * 1000;

let rows = null; // last result, sent to a gameserver as soon as it connects
let building = false;
let timer = null;

function sendTo(wh) {
    if (!rows || !wh || !wh.game_server) return;
    wh.sendMessage(new UserMessages.Leaderboard(rows));
}

async function refresh() {
    if (building || !DBLogic) return;
    building = true;
    try {
        rows = await DBLogic.loadLeaderboardData();
        for (const wh of worldHandlers) sendTo(wh);
        writePublicFile(rows);
    } catch (err) {
        console.warn('leaderboard: not refreshed: ' + err); // the previous copy stays
    } finally {
        building = false;
    }
}

function writePublicFile(result) {
    const file = MainConfig && MainConfig.leaderboard_file;
    if (!file) return;
    const top = parseInt(MainConfig.leaderboard_file_top, 10) > 0
        ? parseInt(MainConfig.leaderboard_file_top, 10)
        : 100;

    const categories = {};
    const ranked = new Set();
    for (const { key, ranked: list } of rankLeaderboard(result)) {
        categories[key] = list.slice(0, top);
        for (const r of list) ranked.add(r[0]);
    }
    // Names for the achievement categories ("ach<index>"), for the public page
    // (client/leaderboard.html), from lang.json ACHIEVEMENTS_<index>_RANKING.
    const lang = (LangJson && LangJson.EN) || {};
    const labels = {};
    for (const key of Object.keys(categories)) {
        const m = /^ach(\d+)$/.exec(key);
        if (m) labels[key] = lang['ACHIEVEMENTS_' + m[1] + '_RANKING'] || 'Achievement ' + m[1];
    }
    const json = JSON.stringify({
        updated: new Date().toISOString(),
        players: ranked.size,
        categories,
        labels
    });

    const tmp = path.join(
        path.dirname(file),
        '.' + path.basename(file) + '.' + process.pid + '.tmp'
    );
    fs.writeFile(tmp, json, (err) => {
        if (err) {
            console.warn('leaderboard: could not write ' + tmp + ': ' + err.message);
            return;
        }
        fs.rename(tmp, file, (err2) => {
            if (err2) {
                console.warn('leaderboard: could not replace ' + file + ': ' + err2.message);
                fs.unlink(tmp, () => {});
            }
        });
    });
}

const Leaderboard = {
    // Called once the database is ready (app/bootstrap.js).
    start() {
        if (timer) return;
        refresh();
        timer = setInterval(refresh, REFRESH_MS);
        timer.unref();
    },

    // A gameserver just authenticated (WorldHandler.handleGameServerInfo):
    // give it the current rankings now rather than at the next refresh.
    sendToWorld(wh) {
        if (rows) sendTo(wh);
        else refresh();
    }
};

export default Leaderboard;
