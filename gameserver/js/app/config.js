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

// The gameserver's settings: what each must be, and what it is when config.json
// doesn't say. Loaded by shared/server/config.js.

import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { completeConfig, loadServerConfig, textToNumber } from '../../shared/server/config.js';

const HOSTS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../production_hosts');

const number = (schema = z.number()) => z.preprocess(textToNumber, schema);
const port = number(z.number().int().positive());
const text = z.string().optional();

const REQUIRED = ['port', 'user_address', 'user_port', 'world_id'];

const SETTINGS = {
    // where players connect
    protocol: z.string().default('http'),
    address: text,
    ip: text,
    port,
    https_cert: text,
    https_key: text,
    version: number().optional(),
    // the userserver
    user_address: z.string(),
    user_port: port,
    user_protocol: text, // as "protocol" if not set
    user_password: text,
    user_tls_ca: text,
    user_tls_insecure: z.boolean().default(false),
    // open at once from one address; 0: no limit (ws/connectionlimit.js)
    max_connections_per_ip: number(z.number().min(0)).default(50),
    // reverse proxies whose X-Forwarded-For says who a player is (the same file)
    trusted_proxies: z.array(z.string()).default([]),
    // this world
    world_id: number(z.number().int()),
    world_name: text,
    world_key: text,
    nb_players_per_world: number(z.number().int().positive()).default(100),
    start_map: z.union([z.number(), z.string()]).default(0),
    // ms a movement packet may be late or early (packets/movevalidator.js)
    max_latency: number(z.number().min(0)).default(100),
    // 0 or less: never
    idle_timeout_minutes: number().default(30),
    // 0: a lost player is removed straight away (net/linger.js)
    disconnect_linger_seconds: number(z.number().min(0)).default(10),
    auction_max_listings_per_player: number(z.number().positive()).default(20),
    client_data: z.looseObject({ shared_dir: z.string().default('shared') }).default({ shared_dir: 'shared' }),
    // 'debug' shows the routine steps too (shared/server/logging.js)
    log_level: z.enum(['info', 'debug']).default('info'),
    // logs every packet
    debug: z.preprocess(textToNumber, z.union([z.number(), z.boolean()])).default(0),
    production: text
};

const finish = (config) => {
    config.user_protocol ||= config.protocol;
    return config;
};

// `customPath` is the optional command-line argument (process.argv[2]).
export const loadConfig = (customPath) =>
    finish(loadServerConfig({ customPath, hostsDir: HOSTS_DIR, settings: SETTINGS, required: REQUIRED }));

// `config` with the defaults of what it leaves out (for tests).
export function withDefaults(config) {
    const full = { ...config };
    completeConfig(full, SETTINGS);
    return finish(full);
}
