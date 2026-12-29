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

// Optional production overrides: if config.production names a module in the
// server's production_hosts/ folder (e.g. "myhost" ->
// production_hosts/myhost.js) and that module's isActive() returns true, its
// settings are merged over config.json (config.js).
//
// `hostsDir` is the server's own production_hosts folder (absolute path),
// passed in by each server because this file lives in shared/.
//
// createRequire keeps the load synchronous (the module path is only known
// at runtime, and dynamic import() is always async).

import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';

const require = createRequire(import.meta.url);

// The settings to merge over `config`, or null for none. Without a
// production_hosts folder there are none, whatever the name. A file that is
// there but doesn't work throws, naming it: the server would otherwise run on
// config.json's settings with nobody knowing.
export function loadProductionSettings(config, hostsDir) {
    const name = config.production;
    if (!name || !fs.existsSync(hostsDir)) return null;

    // Only plain file-name characters, so a config value can never
    // require() something outside production_hosts/.
    if (typeof name !== 'string' || !/^[A-Za-z0-9_-]+$/.test(name))
        throw new Error('"production" is not a valid name: ' + JSON.stringify(name));

    const file = path.join(hostsDir, name + '.js');
    if (!fs.existsSync(file)) {
        console.warn('"production" is "' + name + '", but there is no ' + file + ': its settings are not used.');
        return null;
    }
    try {
        const production = require(file);
        return production.isActive() ? production : null;
    } catch (err) {
        throw new Error('Could not load ' + file + ' (it must export isActive()): ' + err.message, { cause: err });
    }
}
