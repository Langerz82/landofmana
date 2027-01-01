// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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
// A classic script in debug.html's head. In the Cordova builds the phone's status bar stays
// hidden, also after the keyboard, which brings it back.
const hideStatusBar = function () {
    if (typeof StatusBar !== 'undefined') StatusBar.hide();
};
document.addEventListener('DOMContentLoaded', function () {
    window.addEventListener('keyboardDidHide', hideStatusBar);
    hideStatusBar();
});
