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

// Which side this shared code is running on. The gameserver sets it to true
// (gameserver/js/core/serverflag.js) and the web client to false
// (client/js/serverflag.js), as the first thing each of them does. Shared code
// uses it where the two differ a little:
//
//     if (IS_SERVER) this.map.entities.updateSpatial(this);
//
// Something that needs a module of one side only (Messages, the renderer) can't
// be in shared/: it goes in that side's own subclass.
//
// A live binding: importers always see the current value. Read it inside
// functions, not while a module is loading, when it may not have been set yet.
export let IS_SERVER;

export function setServerFlag(value) {
    if (IS_SERVER !== undefined && IS_SERVER !== value)
        throw new Error('serverflag: already set to ' + IS_SERVER);
    IS_SERVER = value;
}
