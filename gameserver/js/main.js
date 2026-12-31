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

// Gameserver entry point: node ./js/main [config file]
// config.js loads the settings, bootstrap.js starts the server,
// lifecycle.js handles saving and shutdown, console/prompt.js the console.

// First: it tells shared/js which side it runs on.
import './core/serverflag.js';
import './core/common.js';
import './data/data.js';

import path from 'path';
import { fileURLToPath } from 'url';
import { setLogLevel, teeConsoleToFile } from '../shared/server/logging.js';
import { loadConfig } from './app/config.js';
import { installSteadyClock } from './core/steadyclock.js';
import { startGameServer } from './app/bootstrap.js';
import Lifecycle from './app/lifecycle.js';
import { startConsole } from './console/prompt.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Before anything looks at the time.
installSteadyClock();

// Every console line is redacted and copied to console.log (see
// shared/server/logging.js).
teeConsoleToFile(path.join(__dirname, '../console.log'));

const config = loadConfig(process.argv[2]);
setLogLevel(config.log_level);
const lifecycle = new Lifecycle();
const { world } = startGameServer(config, lifecycle);
lifecycle.installProcessHandlers();
startConsole(lifecycle, () => world);
