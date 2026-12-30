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

// The entry point, loaded by <script type="module" src="js/home.js">.
// underscore (_), jQuery ($) and PIXI are classic <script> globals, not imports: underscore
// attaches to the top-level `this`, which is undefined in a module. They are listed in
// eslint.globals.js; everything of the client's own is imported by name.
// serverflag.js comes first: it tells shared/js which side it runs on. utils.js is next because it also extends built-in types (String.format() and others), which
// modules rely on without importing it.
import './serverflag.js';
import './utils.js';
import './main/main.js';
