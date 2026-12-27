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

// The gameserver's console admin commands (typed at the "Command:" prompt,
// prompt.js): notify/say/announce, banplayer, banuser, unbanuser, modgems,
// modgold, reloadauction, save, exit/quit, forcequit.

// These change a character in the world, not one in the database.
function onlinePlayer(cmd, world, playerName) {
    const player = world.getPlayerByName(playerName);
    if (!player) console.info(cmd + ' - ' + playerName + ' is not online, nothing changed.');
    return player;
}

function modgems(args, { world }) {
    const playerName = args[0];
    const gems = parseInt(args[1], 10);
    if (!playerName || isNaN(gems)) {
        console.info('modgems - provide the character name and how many gems to add.');
        return;
    }
    const player = onlinePlayer('modgems', world, playerName);
    if (!player) return;
    const done = player.items.modifyGems(gems);
    console.info(
        'modgems - ' + player.name + (done ? '' : ' not changed, too few gems:') +
            ' has ' + player.user.gems + ' gems.'
    );
}

function modgold(args, { world }) {
    const playerName = args[0];
    const gold = parseInt(args[1], 10);
    if (!playerName || isNaN(gold)) {
        console.info('modgold - provide the character name and how much gold to add.');
        return;
    }
    const player = onlinePlayer('modgold', world, playerName);
    if (!player) return;
    const done = player.items.modifyGold(gold);
    console.info(
        'modgold - ' + player.name + (done ? '' : ' not changed, too little gold:') +
            ' has ' + player.items.gold[0] + ' gold.'
    );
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

// Account names are lower-case.
const accountName = (typed) => (typed || '').toLowerCase();

function banuser(args, { world }) {
    const username = accountName(args[0]);
    const duration = parseInt(args[1], 10);
    if (!username || !duration) {
        console.info('banuser - provide the username and how many days banned.');
        return;
    }
    world.ban.banuser(username, duration);
}

function unbanuser(args, { world }) {
    const username = accountName(args[0]);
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
// they need: the running `world`, closeServer() and saveServer().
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

function reloadAuction() {
    console.info(
        'reloadauction: no on-demand auction data source from the ' +
            'userserver exists -- auction data is only refreshed via ' +
            'UW_LOAD_PLAYER_AUCTIONS pushes. No-op.'
    );
}
