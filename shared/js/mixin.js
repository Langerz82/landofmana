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

// Builds one large class from several files: copies the methods of each
// source class onto the target's prototype, so they share the target's
// state (`this`) as if they had been written in the class itself. Use it
// for slices of one object that all work on the same fields; give a concern
// with its own state its own component object instead.

export function mixin(target, ...sources) {
    for (const source of sources) {
        for (const name of Object.getOwnPropertyNames(source.prototype)) {
            if (name === 'constructor') continue;
            if (Object.prototype.hasOwnProperty.call(target.prototype, name)) {
                throw new Error(
                    'mixin: ' + target.name + '.' + name + ' is already defined (' + source.name + ')'
                );
            }
            Object.defineProperty(
                target.prototype,
                name,
                Object.getOwnPropertyDescriptor(source.prototype, name)
            );
        }
    }
    return target;
}
