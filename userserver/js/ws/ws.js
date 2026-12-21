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

// The userserver's transport: the shared socket.io listener
// (shared/server/ws/) that both players and gameservers connect to.
// Configures it for this process: per-packet logging follows config.json's
// "debug", and malformed packets are written to reject.log.

import { Server } from 'socket.io';
import {
    configureWs,
    WebsocketServer,
    SocketioConnection
} from '../../shared/server/ws/index.js';
import { MainConfig } from '../core/context.js';
import { logRejectedPacket } from '../net/rejectlog.js';

configureWs({
    IoServer: Server,
    isDebug: () => !!(MainConfig && MainConfig.debug),
    // Full detail (the parse error and the raw text, as a ready
    // `replay <raw>` command) goes to reject.log -- see rejectlog.js and
    // replay.js, which re-decodes a pasted packet the same way.
    onMalformed: ({ compressed, addrSuffix, error, raw }) => {
        logRejectedPacket(
            'source=ws-' +
                (compressed ? 'compressed' : 'raw') +
                ' reason: json-parse-failed' +
                addrSuffix +
                ' error=' +
                error.message,
            raw
        );
        console.info(
            'Dropping malformed ' +
                (compressed ? 'compressed ' : '') +
                'message' +
                addrSuffix +
                ' -- see reject.log'
        );
    }
});

const ws = {};

ws.WebsocketServer = WebsocketServer;
ws.socketioConnection = SocketioConnection;

export default ws;
