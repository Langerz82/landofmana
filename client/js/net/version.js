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

import config from '../config.js';
import { game } from '../context.js';
import log from '../log.js';

// Whether this client is the version a server wants (UC_VERSION, WC_VERSION).
// If not, tells the player how to update, and sends mobile players to the
// update page.
export default function checkVersion(serverVersion) {
    const version = Number(config.build.version);
    log.info('config.build.version=' + version);
    if (Number(serverVersion) === version) return true;

    $('#container').addClass('error');
    const updatePage = game.isDesktop ? '' : config.updatePage();
    let message = 'Please download the new version of Land Of Mana.<br/>';
    if (updatePage)
        message +=
            '<br/>For mobile see: <a href="' +
            updatePage +
            '" target="_self">UPDATE LINK</a> or search Google play for "Land of Mana".';
    else message += '<br/>For most browsers press Ctrl+F5 to reload the game cache files.';
    game.clienterror_callback(message);
    if (updatePage) window.location.replace(updatePage);
    return false;
}
