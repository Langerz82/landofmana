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

// The gameserver's transports: the shared socket.io listener game clients
// connect to (shared/server/ws/), plus UserConnection, the gameserver's own
// outbound link to the userserver. Configures the shared transport for this
// process.

import { Server } from 'socket.io';
import {
    configureWs,
    WebsocketServer,
    SocketioConnection
} from '../../shared/server/ws/index.js';
import { G_DEBUG } from '../core/constants.js';
import UserConnection from './userconnection.js';

configureWs({
    IoServer: Server,
    // G_DEBUG is a live binding: set from config.json's "debug" at startup.
    isDebug: () => G_DEBUG
});

const WS = {};

WS.WebsocketServer = WebsocketServer;
WS.socketioConnection = SocketioConnection;
WS.userConnection = UserConnection;

export default WS;
