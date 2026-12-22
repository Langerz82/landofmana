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
// wipequests, xplevels, storageformat, achievementtotals, achievementxp, replay,
// funnel, save, exit/quit, forcequit.

import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { DBLogic, worldHandlers } from '../core/context.js';
import { BCRYPT_SALT_ROUNDS } from '../user/security.js';
import { replayPacket } from './replay.js';
import { funnelReport } from '../services/funnel.js';

// `setpass <username> <new password>`
function changePassword(args) {
    const username = (args[0] || '').trim().toLowerCase();
    const password = args[1];
    if (!username || !password) {
        console.info('usage: setpass <username> <new password>');
        return;
    }
    if (!DBLogic) {
        console.error('setpass: database not ready yet.');
        return;
    }
    // FIX: this hashed the bare password, which no login can match: the clients
    // send sha1(username + password), and that is what gets bcrypted (the same
    // as user/accounthandler.js handleForgotPassword).
    const loginValue = crypto.createHash('sha1').update(username + password).digest('hex');
    DBLogic.userExists(username, (err, exists) => {
        if (err || !exists) {
            console.error('setpass: ' + (err ? err.message : 'no such account: ' + username));
            return;
        }
        bcrypt.hash(loginValue, BCRYPT_SALT_ROUNDS, (err2, hash) => {
            if (err2) {
                console.error('setpass - bcrypt.hash failed: ' + err2.message);
                return;
            }
            DBLogic.savePassword(username, hash, '');
            // A pending forgot-password reset or old name no longer applies.
            DBLogic.clearUserFields(username, ['resetHash', 'resetExpires', 'legacy_name']);
            DBLogic.revokeLoginTokens(username);
            console.info('setpass: password changed for ' + username);
        });
    });
}

// One-time, admin-triggered console command -- run this manually if/when
// there turn out to be accounts left over from before "looks_b64" existed,
// still holding a plain u:<username> "looks" field (a format nothing in
// this codebase understands any more) and/or a "looks2" field that somehow
// didn't get picked up by the automatic migrateLooksToBase64() startup
// migration. See database/redis/migrations/looks.js's resetLegacyLooksToDefault() for the full
// rationale: rather than try to decode either legacy field, it just seeds
// affected accounts with the same beginner-default appearance a brand-new
// account gets and deletes both stale fields wherever it finds them,
// landing every account it touches on "looks_b64" like everyone else. Safe
// to run more than once (an account with neither legacy field left is
// skipped), but there's no reason to -- it's expected to only ever need
// running once, hence no automatic wiring into migrationReady (redis.js)
// the way the real "looks2" -> "looks_b64" migration has.
function fixLegacyLooks() {
    if (!DBLogic) {
        console.error('fixlegacylooks: database not ready yet.');
        return;
    }
    console.info('fixlegacylooks: starting...');
    DBLogic.resetLegacyLooksToDefault((err) => {
        if (err) {
            console.error(
                'fixlegacylooks: finished with errors -- see log above.'
            );
            return;
        }
        console.info('fixlegacylooks: done -- see log above for how many accounts were reset.');
    });
}

// One-off, admin-triggered console command -- unconditionally clears every
// player's in-progress quest list ('newquests'/'newquests2'), every single
// time it's run. Unlike fixLegacyLooks() above (which repairs stragglers
// left over from one specific historical migration and is safe to leave
// running repeatedly since it's a no-op once an account is clean), this has
// no "already handled" flag and no notion of stale-vs-current data -- it
// wipes whatever's currently saved, full stop. Run it deliberately, e.g.
// right after a quest-content change that would otherwise leave players
// stuck holding quest progress that no longer lines up with the new
// quest/NPC data. See database/redis/migrations/quests.js's wipeAllNewQuests() for the full
// rationale.
function wipeNewQuests() {
    if (!DBLogic) {
        console.error('wipenewquests: database not ready yet.');
        return;
    }
    console.info('wipenewquests: starting...');
    DBLogic.wipeAllNewQuests((err) => {
        if (err) {
            console.error(
                'wipenewquests: finished with errors -- see log above.'
            );
            return;
        }
        console.info(
            'wipenewquests: done -- see log above for how many players were wiped.'
        );
    });
}

// ADMIN: `wipequests [force]` -- clears every player's in-progress AND
// completed quests (database/redis/migrations/quests.js's wipeAllQuests()), so everyone starts every
// quest again, e.g. after the quest ids changed. Refuses while anyone is
// logged in: an online player's quests live in the gameserver's memory, and
// its next save would write them straight back. `wipequests force` runs it
// anyway (those players keep their quests).
function wipeQuests(args) {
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
    DBLogic.wipeAllQuests((err) => {
        if (err) {
            console.error('wipequests: finished with errors -- see log above.');
            return;
        }
        console.info(
            'wipequests: done -- see log above for how many players were wiped.'
        );
    });
}

// ADMIN: `setadmin <username> [1|0]` -- grants (default) or revokes the
// account-level admin flag stored on u:<username> in Redis (see redis.js's
// setUserAdmin()/loadPlayerUserInfo()). The gameserver reads it when a
// character loads, so the change takes effect on that account's next
// login (log out and back in if they're currently online).
function setAdmin(args) {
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
    DBLogic.setUserAdmin(username, flag, (name, ok, err) => {
        if (ok) {
            console.info(
                'setadmin: ' +
                    name +
                    (flag ? ' is now an admin' : ' is no longer an admin') +
                    ' (takes effect on next login).'
            );
        } else {
            console.error(
                'setadmin: failed for ' +
                    name +
                    (err ? ': ' + err.message : ' -- no such account.')
            );
        }
    });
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
function xpLevels(args) {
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
    const done = () => {
        xpLevelsBusy = false;
    };

    if (xpLevelsBusy) {
        console.info('xplevels: already running, wait for it to finish.');
        return;
    }

    switch (sub) {
        case 'dry':
            xpLevelsBusy = true;
            DBLogic.migrateXpLevels('dry', isOnline, done);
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
            xpLevelsBusy = true;
            DBLogic.migrateXpLevels('run', isOnline, done);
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
            xpLevelsBusy = true;
            DBLogic.undoXpLevels(isOnline, done);
            break;
        case 'clearbackup':
            DBLogic.clearXpLevelsBackup();
            break;
        case 'startup': {
            const key = 'migrations:xplevels_on_startup';
            if (opt === 'on' || opt === 'off') {
                DBLogic.setXpLevelsStartup(opt === 'on', (err) => {
                    if (err) console.error('xplevels: could not set ' + key + ': ' + err.message);
                    else console.info('xplevels: ' + key + ' = ' + (opt === 'on' ? 'true -- runs once at the next start.' : 'false -- will not run at startup.'));
                });
            } else {
                DBLogic.getXpLevelsStartup((err, v) => {
                    if (err) console.error('xplevels: could not read ' + key + ': ' + err.message);
                    else console.info('xplevels: ' + key + ' = ' + (v === null ? 'not set (runs at the next start)' : v === 'false' ? 'false (will not run at startup)' : v + ' (runs at the next start)'));
                });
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
function storageFormat(args) {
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
    const done = () => {
        storageFormatBusy = false;
    };

    switch (sub) {
        case 'status':
            storageFormatBusy = true;
            DBLogic.storageFormatStatus(done);
            break;
        case 'run':
            storageFormatBusy = true;
            DBLogic.migrateToReadableFormat(done);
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
            storageFormatBusy = true;
            DBLogic.migrateToLegacyFormat(done);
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

    // (a new password isn't logged)
    console.info('cmd: ' + (cmdarg === 'setpass' ? 'setpass ' + (args[0] || '') + ' ***' : cmd));

    switch (cmdarg) {
        case 'setpass':
            changePassword(args);
            break;
        case 'setadmin':
            setAdmin(args);
            break;
        case 'fixlegacylooks':
            fixLegacyLooks();
            break;
        case 'wipenewquests':
            wipeNewQuests();
            break;
        case 'wipequests':
            wipeQuests(args);
            break;
        case 'xplevels':
            xpLevels(args);
            break;
        case 'storageformat':
            storageFormat(args);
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
        case 'achievementtotals':
            // "achievementtotals down confirm": saved achievements back to
            // rank + count, for rolling back to a build from before running
            // totals (database/redis/migrations/achievementtotals.js).
            if (args[0] === 'down' && args[1] === 'confirm' && DBLogic) {
                DBLogic.achievementTotalsDown((err) => {
                    if (err) console.error('achievementtotals down failed: ' + (err.stack || err));
                });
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
                DBLogic.achievementXpRebase((err) => {
                    if (err) console.error('achievementxp rebase failed: ' + (err.stack || err));
                });
            } else {
                console.info('usage: achievementxp rebase confirm   (no one online -- see migrations/achievementtotals.js)');
            }
            break;
        case 'funnel': {
            // Drop-off counters (funnel.js): "funnel" = last 14 days, "funnel 30" ...
            const days = Math.min(Math.max(parseInt(args[0], 10) || 14, 1), 90);
            funnelReport(days, (lines) => lines.forEach((l) => console.info(l)));
            break;
        }
        case 'exit':
        case 'quit':
        case 'q':
        case 'x':
            server.closeServer();
            break;
        // FIX: 's'/'save' used to fall through to closeServer() above, so
        // typing "save" shut the whole server down.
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
