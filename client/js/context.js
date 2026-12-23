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

// The running client: the App (login screens and page) and the Game, imported
// by name where they're needed (as gameserver/js/core/context.js does).
//
// The `let` exports are live bindings: importers always see the current value.
// Nothing here imports other modules, so any module can import it without
// creating an import cycle.

// null until main.js creates it. App's constructor sets it first thing, since
// code it calls already uses it.
export let app = null;
export function setApp(value) {
    app = value;
}

// undefined until main.js creates it, once the page is ready.
export let game;
export function setGame(value) {
    game = value;
}
