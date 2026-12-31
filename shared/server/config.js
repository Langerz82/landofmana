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

// Loads a server's settings: the file named on the command line, or
// config_local.json (git-ignored), or config.json -- one of them, not merged --
// with production_hosts overrides and environment secrets applied on top.
//
// Every setting is then checked and given its default, once, here. The rest of
// the server reads MainConfig.x as it is.
//
// `settings` is each server's own list (js/app/config.js):
//   { name: a Zod schema, with .default(...) if it has one }
// `required` names those the server can't start without. Settings that are not
// listed are passed through unchecked.

import fs from 'fs';
import { loadProductionSettings } from './productionconfig.js';
import { hideSecrets } from './redact.js';

const DEFAULT_CONFIG_PATH = './config.json';
const LOCAL_CONFIG_PATH = './config_local.json';
const PUBLIC_DEFAULT_PASSWORD = 'thisisatest';
// Whether anyone could know it: the value in the repository, or none at all.
export const isPublicPassword = (password) => !password || password === PUBLIC_DEFAULT_PASSWORD;
// Settings that must not show up in the logs.
const SECRET_SETTINGS = ['user_password', 'redis_password', 'smtp_password', 'paypal_client_secret'];

// For z.preprocess(): a number written as text ("30") counts as one.
export const textToNumber = (v) =>
    typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : v;

// Fills in `config`'s defaults and returns what is wrong with it:
// [{ name, message }]. A setting that isn't valid gets its default too; one
// without a default is left as it is.
export function completeConfig(config, settings) {
    const problems = [];
    for (const [name, schema] of Object.entries(settings)) {
        const res = schema.safeParse(config[name]);
        if (res.success) {
            if (res.data !== undefined) config[name] = res.data;
            continue;
        }
        const fallback = schema.safeParse(undefined);
        const hasDefault = fallback.success && fallback.data !== undefined;
        if (hasDefault) config[name] = fallback.data;
        problems.push({
            name,
            message: res.error.issues.map((issue) => issue.message).join('; ') +
                (hasDefault ? ' -- using ' + JSON.stringify(fallback.data) : '')
        });
    }
    return problems;
}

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

// SECURITY: "user_password" is the secret the gameserver uses to prove
// itself to the userserver. The value in the repo's config.json is public,
// so take the real one from the LOM_USER_PASSWORD environment variable
// when set (or from a config_local.json), and warn loudly while the public
// default is still in use (the userserver doesn't start with it where other
// machines can connect: its app/config.js). Both servers must use the same value.
function applySecrets(config) {
    if (process.env.LOM_USER_PASSWORD) {
        config.user_password = process.env.LOM_USER_PASSWORD;
    }
    if (isPublicPassword(config.user_password)) {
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

// customPath: the optional command-line argument. hostsDir: the server's own
// production_hosts folder (absolute).
export function loadServerConfig({ customPath, hostsDir, settings, required }) {
    let file = customPath || LOCAL_CONFIG_PATH;
    let config = readConfigFile(file);
    if (!config) {
        file = DEFAULT_CONFIG_PATH;
        config = readConfigFile(file);
    }
    if (!config) {
        console.error('Server cannot start without any configuration file.');
        process.exit(1);
    }

    try {
        Object.assign(config, loadProductionSettings(config, hostsDir));
    } catch (err) {
        console.error(err.message + ' -- not starting.');
        process.exit(1);
    }
    applySecrets(config);
    hideSecrets(SECRET_SETTINGS.map((name) => config[name]).concat(process.env.LOM_PAYPAL_CLIENT_SECRET));

    let fatal = false;
    for (const { name, message } of completeConfig(config, settings)) {
        const isRequired = required.includes(name);
        if (isRequired) fatal = true;
        (isRequired ? console.error : console.warn)('Config "' + file + '": ' + name + ': ' + message);
    }
    if (fatal) {
        console.error('Config "' + file + '" is missing or has invalid required settings -- not starting.');
        process.exit(1);
    }
    return config;
}
