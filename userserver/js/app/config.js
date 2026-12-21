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

// Loads the userserver configuration: the file named on the command line (or
// config_local.json, which is git-ignored), falling back to config.json. Then
// production_hosts overrides and environment secrets are applied on top.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import ProductionConfig from '../../shared/server/productionconfig.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_CONFIG_PATH = './config.json';
const LOCAL_CONFIG_PATH = './config_local.json';
const PUBLIC_DEFAULT_PASSWORD = 'thisisatest';

// Returns the parsed file, or null if it can't be read. A file that isn't
// valid JSON stops the server with a message naming the file.
function readConfigFile(file) {
    let text;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (err) {
        return null;
    }
    try {
        return JSON.parse(text);
    } catch (parseErr) {
        console.error('Failed to parse config file "' + file + '": ' + parseErr.message);
        process.exit(1);
    }
}

function applyProductionOverrides(config) {
    const production = new ProductionConfig(config, path.join(__dirname, '../../production_hosts'));
    if (production.inProduction()) {
        Object.assign(config, production.getProductionSettings());
    }
}

// SECURITY: "user_password" is the secret the gameserver uses to prove
// itself to the userserver. The value in the repo's config.json is public,
// so take the real one from the LOM_USER_PASSWORD environment variable
// when set (or from a config_local.json, which is git-ignored), and warn
// loudly while the public default is still in use. Both servers must use
// the same value.
function applySecrets(config) {
    if (process.env.LOM_USER_PASSWORD) {
        config.user_password = process.env.LOM_USER_PASSWORD;
    }
    if (!config.user_password || config.user_password === PUBLIC_DEFAULT_PASSWORD) {
        console.warn(
            '*** WARNING: "user_password" is ' +
                (config.user_password
                    ? 'still the public default "' + PUBLIC_DEFAULT_PASSWORD + '"'
                    : 'empty') +
                '. Set LOM_USER_PASSWORD (or user_password in config_local.json) ' +
                'to the same long random value on the userserver and every gameserver. ***'
        );
    }
}

// `customPath` is the optional command-line argument (process.argv[2]).
// The custom/local file is used instead of config.json, not merged with it.
export function loadConfig(customPath) {
    const config = readConfigFile(customPath || LOCAL_CONFIG_PATH) || readConfigFile(DEFAULT_CONFIG_PATH);
    if (!config) {
        console.error('Server cannot start without any configuration file.');
        process.exit(1);
    }
    applyProductionOverrides(config);
    applySecrets(config);
    return config;
}
