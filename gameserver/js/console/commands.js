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

// The gameserver's console admin commands (typed at the "Command:" prompt
// main.js shows): notify/say/announce, banplayer, banuser, unbanuser, modgems,
// modgold, reloadauction, save, exit/quit, forcequit.

function modgems(args, { world }) {
    const playerName = args[0];
    // FIX: unparsed, so `modgems bob abc` set that player's gems to NaN.
    const gems = parseInt(args[1], 10);
    if (isNaN(gems)) return;

    const player = world.getPlayerByName(playerName);
    // FIX: modifyGems() is defined on PlayerItems (player.items), not on
    // player.user (which just holds account data like .gems/.looks) -- this
    // threw "not a function" whenever an admin ran the modgems console command.
    if (player && player.items) player.items.modifyGems(gems);
}

function modgold(args, { world }) {
    const playerName = args[0];
    // FIX: this was passed straight through as the raw console-input
    // string. PlayerItems.modifyGold() checks `this.gold[type]+gold < 0`
    // BEFORE parseInt-ing `gold` (it only parses right before applying the
    // change), so a string argument here triggered JS string concatenation
    // in that guard (e.g. 100 + "-50" -> "100-50", a non-numeric string
    // that always fails `< 0`) -- silently defeating the check meant to
    // stop this admin command from driving a player's gold negative.
    // Parsing here, like every other caller of modifyGold already does,
    // keeps the guard working as a real numeric comparison.
    const gold = parseInt(args[1], 10);
    // FIX: a non-numeric args[1] (bad console input) parses to NaN, and
    // `NaN < 0` is false, so the same negative-balance guard above would
    // let it straight through and corrupt this.gold[type] to NaN. Reject
    // it here rather than trusting the guard to catch it.
    if (isNaN(gold)) return;

    const player = world.getPlayerByName(playerName);
    // FIX: modifyGold() is defined on PlayerItems (player.items), not on
    // Player itself -- this threw "not a function" whenever an admin ran
    // the modgold console command.
    if (player && player.items) player.items.modifyGold(gold);
}

function banplayer(args, { world }) {
    const playerName = args[0];
    const duration = parseInt(args[1], 10);
    if (!duration) {
        console.info('banplayer - provide how many days banned.');
        return;
    }
    world.ban.banplayer(playerName, duration);
}

function banuser(args, { world }) {
    const username = args[0];
    const duration = parseInt(args[1], 10);
    if (!duration) {
        console.info('banuser - provide how many days banned.');
        return;
    }
    world.ban.banuser(username, duration);
}

function unbanuser(args, { world }) {
    const username = args[0];
    if (!username) {
        console.info('unbanuser - provide the username.');
        return;
    }
    world.ban.unbanuser(username);
}

function notify(args, { world }) {
    world.notifyWorld(args.join(' '));
}

// Runs one line typed at the "Command:" prompt. `server` provides what
// belongs to main.js: the running `world`, closeServer() and saveServer().
export function runCommand(cmd, server) {
    const args = cmd.split(' ');
    const cmdarg = args[0];
    args.shift();
    console.info('cmd: ' + cmd);

    switch (cmdarg) {
        case 'notify':
        case 'say':
        case 'announce':
            notify(args, server);
            break;
        case 'banplayer':
            banplayer(args, server);
            break;
        case 'banuser':
            banuser(args, server);
            break;
        case 'unbanuser':
            unbanuser(args, server);
            break;
        case 'modgems':
            modgems(args, server);
            break;
        case 'modgold':
            modgold(args, server);
            break;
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
            break;
        case 'reloadauction':
            reloadAuction();
            break;
        default:
            console.info('Unknown command.');
    }
}

// FIX: same undefined `worlds` (plural) issue as onRequestStatus above --
// this server only ever has the single module-scoped `world`. Beyond that,
// world.auction.load() was called with no argument at all -- auction data
// only ever arrives asynchronously as a push from the userserver (see
// user/userhandler.js#handleLoadPlayerAuctions), there's no message this
// server can send to request a fresh copy on demand. That undefined `data`
// made it into Auction.load()'s `for (const rec of data)` loop and threw
// "data is not iterable", caught only by the top-level uncaughtException
// handler -- so the command silently did nothing useful (and spammed the
// error log) instead of reloading anything. auction.js's load() now guards
// against non-array input and no-ops safely, but there's still nothing
// meaningful for this command to do until a request/response message to
// the userserver exists, so it just logs that explicitly instead of
// pretending to succeed.
function reloadAuction() {
    console.info(
        'reloadauction: no on-demand auction data source from the ' +
            'userserver exists -- auction data is only refreshed via ' +
            'UW_LOAD_PLAYER_AUCTIONS pushes. No-op.'
    );
}
