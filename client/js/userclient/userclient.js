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

// The connection to the user server (net/connection.js): logging in, accounts
// and choosing a character, until the game server takes over (GameClient).
// Which method handles which message is in usermessages.js.
import Connection from '../net/connection.js';
import USER_MESSAGES from './usermessages.js';
import { app } from '../context.js';
// The message handlers and the sendXxx() methods, added to
// UserClient.prototype below.
import { installUserClientCallbacks } from './userclientcallbacks.js';
import { installUserClientSend } from './userclientsend.js';

export default class UserClient extends Connection {
    // config: { protocol, host, port } (config/config_build*.json). An https
    // page needs protocol "https": browsers block an http connection from it.
    constructor(config, useServer) {
        super(USER_MESSAGES);
        this.useServer = useServer;
        // Set by app.js: told, with the text shown, when connecting fails or
        // the connection is lost, so the login form shows it too.
        this.fail_callback = null;

        // Used by userclientcallbacks.js.
        this.jqPlayerSelect = $('#player_select');
        this.jqPlayerServer = $('#player_server');
        this.jqPlayerCreateForm = $('#player_create_form');

        app.jqLoginInfo.text('Connecting to RRO2 server...');
        this.open(config.protocol + '://' + config.host + ':' + config.port + '/');
    }

    onConnected() {
        this.sendUserConnected();
    }

    onFailed(message) {
        if (this.fail_callback) this.fail_callback(message);
    }
}

installUserClientCallbacks(UserClient.prototype);
installUserClientSend(UserClient.prototype);
