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

// What the player is dragging or has picked, shared by the windows, the
// shortcut bar and the gamepad.
const uiState = {
    dragItem: null, // inventory / equipment item: { type, slot, item, ... }
    dragBank: null, // bank item: { type, slot, item }
    shortcutData: null, // skill picked in the skills window, for a shortcut slot
    shortcutStyle: 'horizontal-asc' // the shortcut bar's layout (settingshandler.js)
};

export default uiState;
