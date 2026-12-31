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

// The userserver's console admin commands (typed at the "Command:" prompt
// prompt.js shows): setpass, setadmin, fixlegacylooks, wipenewquests,
// wipequests, movetostart, xplevels, storageformat, achievementtotals, achievementxp, replay,
// funnel, failedsaves, gemorders, save, exit/quit, forcequit.

import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { DBLogic, worldHandlers } from '../core/context.js';
import { inBackground } from '../core/background.js';
import { BCRYPT_SALT_ROUNDS } from '../user/security.js';
import { replayPacket } from './replay.js';
import { failedSaves } from './failedsaves.js';
import { gemOrders } from './gemorders.js';
import { funnelReport } from '../services/funnel.js';

// `setpass <username> <new password>`: the password is the rest of the line, as it
// may have spaces in it.
async function changePassword(args) {
    const username = (args[0] || '').trim().toLowerCase();
    const password = args.slice(1).join(' ').trim();
    if (!username || !password) {
        console.info('usage: setpass <username> <new password>');
        return;
    }
    if (!DBLogic) {
        console.error('setpass: database not ready yet.');
        return;
    }
    // The clients send sha1(username + password), and that is what gets
    // bcrypted (the same as user/accounthandler.js handleForgotPassword).
    const loginValue = crypto.createHash('sha1').update(username + password).digest('hex');
    try {
        if (!(await DBLogic.userExists(username))) {
            console.error('setpass: no such account: ' + username);
            return;
        }
        // (an old name, "legacy_name", no longer applies either)
        await DBLogic.changePassword(username, await bcrypt.hash(loginValue, BCRYPT_SALT_ROUNDS), ['legacy_name']);
        console.info('setpass: password changed for ' + username);
    } catch (err) {
        console.error('setpass: ' + err.message);
    }
}

// `fixlegacylooks`: for accounts whose appearances are still in a format from
// before "looks_b64" that the startup migration doesn't convert. They get the
// appearance of a new account. Safe to run more than once. See
// database/redis/migrations/looks.js resetLegacyLooksToDefault().
async function fixLegacyLooks() {
    if (!DBLogic) {
        console.error('fixlegacylooks: database not ready yet.');
        return;
    }
    console.info('fixlegacylooks: starting...');
    try {
        await DBLogic.resetLegacyLooksToDefault();
        console.info('fixlegacylooks: done -- see log above for how many accounts were reset.');
    } catch (err) {
        console.error('fixlegacylooks: finished with errors -- see log above.');
    }
}

// `wipenewquests`: clears every player's in-progress quests
// ('newquests'/'newquests2'), every time it is run. For after a quest-content
// change that would leave players holding quest progress that no longer matches
// any quest or NPC. See database/redis/migrations/quests.js wipeAllNewQuests().
async function wipeNewQuests() {
    if (!DBLogic) {
        console.error('wipenewquests: database not ready yet.');
        return;
    }
    console.info('wipenewquests: starting...');
    try {
        await DBLogic.wipeAllNewQuests();
        console.info('wipenewquests: done -- see log above for how many players were wiped.');
    } catch (err) {
        console.error('wipenewquests: finished with errors -- see log above.');
    }
}

// ADMIN: `wipequests [force]` -- clears every player's in-progress AND
// completed quests (database/redis/migrations/quests.js's wipeAllQuests()), so everyone starts every
// quest again, e.g. after the quest ids changed. Refuses while anyone is
// logged in: an online player's quests live in the gameserver's memory, and
// its next save would write them straight back. `wipequests force` runs it
// anyway (those players keep their quests).
async function wipeQuests(args) {
    if (!DBLogic) {
        console.error('wipequests: database not ready yet.');
        return;
    }
    const online = worldHandlers.reduce(
        (n, wh) => n + (wh.loggedInUsers ? wh.loggedInUsers.size : 0),
        0
    );
    if (online > 0 && args[0] !== 'force') {
        console.info(
            'wipequests: ' +
                online +
                ' player(s) are logged in -- their quests would be saved back when they log out. ' +
                'Run it with no one online, or use "wipequests force" to wipe everyone else anyway.'
        );
        return;
    }
    console.info('wipequests: starting...');
    try {
        await DBLogic.wipeAllQuests();
        console.info('wipequests: done -- see log above for how many players were wiped.');
    } catch (err) {
        console.error('wipequests: finished with errors -- see log above.');
    }
}

// ADMIN: `movetostart [force]` -- every character next enters the world at the
// start (the gameserver's "start_map"), like a new one, instead of where they
// left it. Nothing else about them changes. Run it after `wipequests` to have
// everyone begin the story from its first NPC. Refuses while anyone is logged
// in: their position is saved when they log out. `movetostart force` runs it
// anyway (those players stay where they are).
async function moveToStart(args) {
    if (!DBLogic) {
        console.error('movetostart: database not ready yet.');
        return;
    }
    const online = worldHandlers.reduce(
        (n, wh) => n + (wh.loggedInUsers ? wh.loggedInUsers.size : 0),
        0
    );
    if (online > 0 && args[0] !== 'force') {
        console.info(
            'movetostart: ' +
                online +
                ' player(s) are logged in -- their position would be saved back when they log out. ' +
                'Run it with no one online, or use "movetostart force" to move everyone else anyway.'
        );
        return;
    }
    console.info('movetostart: starting...');
    try {
        await DBLogic.moveAllToStart();
        console.info('movetostart: done -- see log above for how many characters were moved.');
    } catch (err) {
        console.error('movetostart: finished with errors -- see log above.');
    }
}

// ADMIN: `setadmin <username> [1|0]` -- grants (default) or revokes the
// account-level admin flag stored on u:<username> in Redis (see redis.js's
// setUserAdmin()/loadPlayerUserInfo()). The gameserver reads it when a
// character loads, so the change takes effect on that account's next
// login (log out and back in if they're currently online).
async function setAdmin(args) {
    const username = (args[0] || '').trim().toLowerCase();
    if (!username) {
        console.info('usage: setadmin <username> [1|0]');
        return;
    }
    if (!DBLogic) {
        console.error('setadmin: database not ready yet.');
        return;
    }
    const flag = args[1] === undefined ? true : args[1] !== '0';
    try {
        if (!(await DBLogic.setUserAdmin(username, flag))) {
            console.error('setadmin: failed for ' + username + ' -- no such account.');
            return;
        }
        console.info(
            'setadmin: ' + username + (flag ? ' is now an admin' : ' is no longer an admin') +
                ' (takes effect on next login).'
        );
    } catch (err) {
        console.error('setadmin: failed for ' + username + ': ' + err.message);
    }
}

// ADMIN: `xplevels [dry|run|undo|clearbackup] [force|confirm]` -- run after
// changing the XP-per-level table in shared/js/gametypes.js. Resets every
// character's stat points to the default layout for their new level (free
// points to re-spend from level 5) and unequips gear they no longer have the level for
// (into inventory, else bank). See database/redis/migrations/xplevels.js.
//   xplevels / xplevels dry   -- show what would change, write nothing
//   xplevels run [force]      -- apply (backs up originals first)
//   xplevels undo confirm     -- restore the backup (only right after a run)
//   xplevels clearbackup      -- delete the backup once you're happy
// run/undo refuse while anyone is online; "force" runs anyway and skips
// the accounts that are online.
//   xplevels startup [on|off] -- show, arm or disarm the once-at-startup run
//                                (Redis key migrations:xplevels_on_startup)
let xpLevelsBusy = false;
async function xpLevels(args) {
    if (!DBLogic) {
        console.error('xplevels: database not ready yet.');
        return;
    }
    const sub = (args[0] || 'dry').toLowerCase();
    const opt = (args[1] || '').toLowerCase();
    const isOnline = (username) =>
        worldHandlers.some(
            (wh) => wh.loggedInUsers && wh.loggedInUsers.has(username)
        );
    const onlineCount = worldHandlers.reduce(
        (n, wh) => n + (wh.loggedInUsers ? wh.loggedInUsers.size : 0),
        0
    );
    // (the migration logs its own errors)
    const run = async (work) => {
        xpLevelsBusy = true;
        await work.catch(() => {});
        xpLevelsBusy = false;
    };

    if (xpLevelsBusy) {
        console.info('xplevels: already running, wait for it to finish.');
        return;
    }

    switch (sub) {
        case 'dry':
            await run(DBLogic.migrateXpLevels('dry', isOnline));
            break;
        case 'run':
            if (onlineCount > 0 && opt !== 'force') {
                console.info(
                    'xplevels: ' + onlineCount +
                        ' player(s) are logged in -- their stats would be saved back over the fix. ' +
                        'Run it with no one online, or "xplevels run force" to skip those accounts.'
                );
                return;
            }
            await run(DBLogic.migrateXpLevels('run', isOnline));
            break;
        case 'undo':
            if (opt !== 'confirm' && opt !== 'force') {
                console.info(
                    'xplevels: undo puts back the stats, equipment, inventory and bank saved before the last run. ' +
                        'Anything a player gained in those since then is lost. Type "xplevels undo confirm" to go ahead.'
                );
                return;
            }
            if (onlineCount > 0 && opt !== 'force') {
                console.info(
                    'xplevels: ' + onlineCount +
                        ' player(s) are logged in. Run undo with no one online, or "xplevels undo force" to skip them.'
                );
                return;
            }
            await run(DBLogic.undoXpLevels(isOnline));
            break;
        case 'clearbackup':
            await DBLogic.clearXpLevelsBackup();
            break;
        case 'startup': {
            const key = 'migrations:xplevels_on_startup';
            if (opt === 'on' || opt === 'off') {
                await DBLogic.setXpLevelsStartup(opt === 'on');
                console.info('xplevels: ' + key + ' = ' + (opt === 'on' ? 'true -- runs once at the next start.' : 'false -- will not run at startup.'));
            } else {
                const v = await DBLogic.getXpLevelsStartup();
                console.info('xplevels: ' + key + ' = ' + (v === 'true' ? 'true (runs at the next start)' : v === null ? 'not set (runs at the next start if the data is from an old server)' : v + ' (will not run at startup)'));
            }
            break;
        }
        default:
            console.info('usage: xplevels [dry|run [force]|undo confirm|clearbackup|startup [on|off]]');
    }
}

// Readable storage format (database/redis/migrations/readableformat.js). The forward
// conversion runs on its own at startup; this is for checking it and for
// rolling back to a build from before it.
let storageFormatBusy = false;
async function storageFormat(args) {
    if (!DBLogic) {
        console.error('storageformat: database not ready yet.');
        return;
    }
    if (storageFormatBusy) {
        console.info('storageformat: already running, wait for it to finish.');
        return;
    }
    const sub = (args[0] || 'status').toLowerCase();
    const opt = (args[1] || '').toLowerCase();
    const onlineCount = worldHandlers.reduce(
        (n, wh) => n + (wh.loggedInUsers ? wh.loggedInUsers.size : 0),
        0
    );
    // (the migration logs its own errors)
    const run = async (work) => {
        storageFormatBusy = true;
        await work.catch(() => {});
        storageFormatBusy = false;
    };

    switch (sub) {
        case 'status':
            await run(DBLogic.storageFormatStatus());
            break;
        case 'run':
            await run(DBLogic.migrateToReadableFormat());
            break;
        case 'down':
            if (opt !== 'confirm') {
                console.info(
                    'storageformat: "down" converts all saved data back to the old format, ' +
                        'for going back to a build from before the readable format. ' +
                        'Stop this server straight after -- it saves in the readable format again. ' +
                        'Type "storageformat down confirm" to go ahead.'
                );
                return;
            }
            if (onlineCount > 0) {
                console.info(
                    'storageformat: ' + onlineCount +
                        ' player(s) are logged in -- their next save would be in the readable format again. ' +
                        'Run it with no one online.'
                );
                return;
            }
            await run(DBLogic.migrateToLegacyFormat());
            break;
        default:
            console.info('usage: storageformat [status|run|down confirm]');
    }
}

// Runs one line typed at the "Command:" prompt. `server` provides the
// actions that belong to app/lifecycle.js: closeServer() and saveServer().
export function runCommand(cmd, server) {
    const args = cmd.split(' ');
    const cmdarg = args[0];
    args.shift();

    const start = (work) => inBackground(work, cmdarg + ' failed');

    // (a new password isn't logged)
    console.info('cmd: ' + (cmdarg === 'setpass' ? 'setpass ' + (args[0] || '') + ' ***' : cmd));

    switch (cmdarg) {
        case 'setpass':
            start(changePassword(args));
            break;
        case 'setadmin':
            start(setAdmin(args));
            break;
        case 'fixlegacylooks':
            start(fixLegacyLooks());
            break;
        case 'wipenewquests':
            start(wipeNewQuests());
            break;
        case 'wipequests':
            start(wipeQuests(args));
            break;
        case 'movetostart':
            start(moveToStart(args));
            break;
        case 'xplevels':
            start(xpLevels(args));
            break;
        case 'storageformat':
            start(storageFormat(args));
            break;
        case 'replay': {
            // reject.log has a ready `replay <packet>` line for every
            // rejected packet (see rejectlog.js) -- copy that whole line,
            // edit/fix the packet's JSON if that's what was wrong with it,
            // and paste it right here. It runs exactly as if a connected
            // gameserver had sent it, even though it's coming from this
            // command line. formatChecker.check() still applies -- this
            // doesn't skip validation, only the "is a gameserver actually
            // connected" gate. See replay.js.
            const m = cmd.match(/^replay\s+([\s\S]+)$/);
            if (!m) {
                console.info('usage: replay <packet text -- see reject.log for ready-to-paste lines>');
            } else {
                replayPacket(m[1]);
            }
            break;
        }
        case 'failedsaves':
            start(failedSaves(args));
            break;
        case 'gemorders':
            start(gemOrders(args));
            break;
        case 'achievementtotals':
            // "achievementtotals down confirm": saved achievements back to
            // rank + count, for rolling back to a build from before running
            // totals (database/redis/migrations/achievementtotals.js).
            if (args[0] === 'down' && args[1] === 'confirm' && DBLogic) {
                start(DBLogic.achievementTotalsDown());
            } else {
                console.info('usage: achievementtotals down confirm   (rollback only -- see migrations/achievementtotals.js)');
            }
            break;
        case 'achievementxp':
            // "achievementxp rebase confirm": after lowering thresholds or
            // raising the XP in achievements.json, record every achievement as
            // already paid under the new rules -- no XP given. Run with no one
            // online (database/redis/migrations/achievementtotals.js).
            if (args[0] === 'rebase' && args[1] === 'confirm' && DBLogic) {
                start(DBLogic.achievementXpRebase());
            } else {
                console.info('usage: achievementxp rebase confirm   (no one online -- see migrations/achievementtotals.js)');
            }
            break;
        case 'funnel': {
            // Drop-off counters (funnel.js): "funnel" = last 14 days, "funnel 30" ...
            const days = Math.min(Math.max(parseInt(args[0], 10) || 14, 1), 90);
            start(funnelReport(days).then((lines) => lines.forEach((l) => console.info(l))));
            break;
        }
        case 'exit':
        case 'quit':
        case 'q':
        case 'x':
            server.closeServer();
            break;
        case 's':
        case 'save':
            server.saveServer();
            break;
        case 'forcequit':
            server.closeServer();
            process.exit(1);
            break;
        default:
            console.info('Unknown command.');
    }
}
