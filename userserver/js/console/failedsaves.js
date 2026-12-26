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
// `failedsaves`: the saves the database didn't take (failed_saves.log,
// database/failedsaves.js).
//   failedsaves              lists them
//   failedsaves run <number> stores that one, and takes it out of the logs
//   failedsaves run all      stores all that can be stored now, in order
// A save is refused while whoever holds newer data is running: they would
// overwrite it.

import { DBLogic, worldHandlers } from '../core/context.js';
import { listFailedSaves, runFailedSave } from '../database/failedsaves.js';
import { findReservation } from '../world/reservations.js';
import { sendBansToWorlds } from '../world/worlddata.js';

const inGame = (username, playerName) =>
    !!findReservation(username) ||
    worldHandlers.some(
        (wh) =>
            wh.loggedInUsers.has(username) ||
            wh.savingPlayers.has(playerName) ||
            [...wh.pendingLogins.values()].some((user) => user.name === username)
    );

const worldBusy = (worldKey) =>
    worldHandlers.some((wh) => wh.game_server && wh.world && wh.world.key === worldKey) &&
    'the gameserver of ' + worldKey + ' is running, and would overwrite it. Stop it first';

const anyTime = () => false;

// The calls that can be in the log, and why one can't be made now (or false).
const CALLS = {
    savePlayer: (username, playerName) =>
        inGame(username, playerName) && username + ' is in the game, and would overwrite it',
    createPlayerNameInUser: anyTime,
    saveAuctions: worldBusy,
    saveLooks: worldBusy,
    saveGuilds: worldBusy,
    saveBans: anyTime,
    // (added when the player next enters the game)
    addPlayerGoldOffline: anyTime,
    addUserGemsOffline: anyTime
};

function whyNot(entry, entries) {
    if (!entry.calls || !entry.calls.every(([method, args]) => Object.hasOwn(CALLS, method) && Array.isArray(args)))
        return 'its lines in failed_saves.log can\'t be read';
    const older = !entry.once && entries.find((e) => e.id < entry.id && e.names.some((name) => entry.names.includes(name)));
    if (older) return 'number ' + older.id + ' is older and has to go first';
    for (const [method, args] of entry.calls) {
        const why = CALLS[method](...args);
        if (why) return why;
    }
    return null;
}

async function run(id) {
    const entries = listFailedSaves();
    const entry = entries.find((e) => e.id === id);
    if (!entry) return false; // stored in the meantime
    const what = 'failedsaves: ' + id + ' [' + entry.names.join(', ') + '] ';
    const why = whyNot(entry, entries);
    if (why) {
        console.info(what + 'not stored: ' + why + '.');
        return false;
    }
    try {
        await runFailedSave(entry, DBLogic);
    } catch (err) {
        console.error(what + 'not stored, and still in the log: ' + err);
        return false;
    }
    console.info(what + 'stored.');
    return entry.calls.some(([method]) => method === 'saveBans');
}

function list(entries) {
    if (entries.length === 0) {
        console.info('failedsaves: none.');
        return;
    }
    for (const entry of entries) {
        const why = whyNot(entry, entries);
        console.info(entry.title + (why ? '\n    (not now: ' + why + ')' : ''));
    }
    console.info('failedsaves run <number> stores one, failedsaves run all stores all that can be.');
}

let busy = false;
export async function failedSaves([command, which]) {
    if (!DBLogic) {
        console.error('failedsaves: database not ready yet.');
        return;
    }
    const entries = listFailedSaves();
    if (!command) {
        list(entries);
        return;
    }
    const ids = which === 'all' ? entries.map((e) => e.id) : [Number(which)];
    if (command !== 'run' || !(which === 'all' || /^\d+$/.test(which))) {
        console.info('usage: failedsaves [run <number>|run all]');
        return;
    }
    if (busy) {
        console.info('failedsaves: already running, wait for it to finish.');
        return;
    }
    if (which !== 'all' && !entries.some((e) => e.id === ids[0])) {
        console.info('failedsaves: there is no number ' + which + '.');
        return;
    }
    busy = true;
    try {
        let bans = false;
        for (const id of ids) bans = (await run(id)) || bans;
        const left = listFailedSaves();
        // A list without a ban that still isn't stored would lift it.
        if (bans && !left.some((e) => e.names.some((name) => name.startsWith('ban of ')))) await sendBansToWorlds();
        console.info('failedsaves: ' + left.length + ' left.');
    } finally {
        busy = false;
    }
}
