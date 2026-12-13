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

// Per-process settings for the shared socket.io transport. Each server calls
// configureWs() once, from its own js/ws/ws.js, before creating a server.
// The npm pieces (socket.io's Server class, BISON) are passed in here
// because shared/server can't import npm packages (see ../README.md).

export const wsConfig = {
    // socket.io's `Server` class. Required by WebsocketServer.
    IoServer: null,
    // () => boolean. When true, every incoming/outgoing packet is logged.
    isDebug: () => false,
    // ({ compressed, addr, addrSuffix, error, raw }) => void. Called when an
    // incoming packet isn't valid JSON (the packet is then dropped). Default:
    // a console.warn line.
    onMalformed: null,
    // Optional BISON codec (the "bison" package). null = JSON, which is what
    // both servers use.
    bison: null
};

export function configureWs(options) {
    Object.assign(wsConfig, options);
}
