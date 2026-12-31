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

// The userserver's settings: what each must be, and what it is when config.json
// doesn't say. Loaded by shared/server/config.js.

import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { completeConfig, isPublicPassword, loadServerConfig, textToNumber } from '../../shared/server/config.js';
import { isLoopback } from '../../shared/server/tlswarning.js';

const HOSTS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../production_hosts');

const number = (schema = z.number()) => z.preprocess(textToNumber, schema);
const port = number(z.number().int().positive());
// A whole number, `min` or more.
const count = (min) => number(z.number().min(min).transform(Math.floor));
const text = z.string().optional();
const flag = z.preprocess(textToNumber, z.union([z.number(), z.boolean()])).default(0);

const REQUIRED = ['port'];

const DEFAULT_CLIENT_URL = 'https://www.landofmana.com/play-godot/index.html';

const SETTINGS = {
    // where players connect
    protocol: z.string().default('http'),
    ip: text,
    port,
    https_cert: text,
    https_key: text,
    version: number().optional(),
    server_name: z.string().default('Land of Mana'),
    // open at once from one address; 0: no limit (ws/connectionlimit.js)
    max_connections_per_ip: number(z.number().min(0)).default(50),
    // reverse proxies whose X-Forwarded-For says who a player is (the same file)
    trusted_proxies: z.array(z.string()).default([]),
    // where gameservers connect (app/bootstrap.js createWorldListener())
    world_port: port.optional(), // the port after "port" if not set
    world_protocol: text, // as "protocol" if not set
    world_allowed_ips: z.array(z.string()).default([]),
    user_password: text,
    // the database
    redis_host: text,
    redis_port: port.optional(),
    redis_password: text,
    remove_old_values: number().optional(),
    // limits; 0 is a real value
    max_username_attempts: number().default(5),
    max_password_attempts: number().default(3),
    max_accounts_per_ip_per_hour: number().default(5),
    max_guests_per_ip_per_hour: number().default(5),
    // forgotten passwords
    password_reset_cooldown_minutes: number().default(15),
    password_reset_expiry_hours: number(z.number().positive()).default(24),
    // e-mail (services/mailer.js)
    smtp_host: z.string().default(''),
    smtp_port: port.default(587),
    smtp_secure: flag,
    smtp_user: z.string().default(''),
    smtp_password: z.string().default(''),
    mail_from: z.string().default(''),
    // the page players open to play: the link in invites and e-mails
    client_url: text, // DEFAULT_CLIENT_URL if not set
    invite_url: text, // its name in older config files
    // invites (services/invites.js)
    invites_per_hour: count(1).default(5),
    invite_reward_gems: count(0).default(1000),
    // The client text in shared/data/lang.json (INVITE_INFO) says level 10 --
    // change both together.
    invite_reward_level: count(1).default(10),
    invite_expire_days: count(1).default(14),
    // the public page of rankings (world/leaderboard.js); '' for none
    leaderboard_file: z.string().default(''),
    leaderboard_file_top: count(1).default(100),
    // the gem shop (services/gemshop.js); closed while the id or secret is ''
    paypal_mode: z.enum(['sandbox', 'live']).default('sandbox'),
    paypal_client_id: z.string().default(''),
    paypal_client_secret: z.string().default(''),
    crazygames_game_id: z.union([z.string(), z.number()]).default(''),
    // 'debug' shows the routine steps too (shared/server/logging.js)
    log_level: z.enum(['info', 'debug']).default('info'),
    // logs every packet
    debug: flag,
    production: text
};

const finish = (config) => {
    // SECURITY: config.json is in the repository, so the secret can come from here.
    if (process.env.LOM_PAYPAL_CLIENT_SECRET) config.paypal_client_secret = process.env.LOM_PAYPAL_CLIENT_SECRET;
    config.client_url ||= config.invite_url || DEFAULT_CLIENT_URL;
    config.world_port ||= config.port + 1;
    config.world_protocol ||= config.protocol;
    return config;
};

// SECURITY: whoever knows "user_password" can connect to world_port as a gameserver,
// and read and change every account. So not with the one from the repository, unless
// only this machine can connect there.
function checkPassword(config) {
    const ips = config.world_allowed_ips;
    const open = !isLoopback(config.ip) && (ips.length === 0 || ips.some((ip) => !isLoopback(ip)));
    if (!open || !isPublicPassword(config.user_password)) return;
    console.error(
        '"user_password" is not a secret, and other machines can connect to world_port (' + config.world_port +
            ') -- not starting. Set LOM_USER_PASSWORD (or user_password in config_local.json) to the same long ' +
            'random value on the userserver and every gameserver. If they all run on this machine, set ' +
            '"world_allowed_ips" to ["127.0.0.1"] instead.'
    );
    process.exit(1);
}

// `customPath` is the optional command-line argument (process.argv[2]).
export function loadConfig(customPath) {
    const config = finish(loadServerConfig({ customPath, hostsDir: HOSTS_DIR, settings: SETTINGS, required: REQUIRED }));
    checkPassword(config);
    return config;
}

// `config` with the defaults of what it leaves out (for tests).
export function withDefaults(config) {
    const full = { ...config };
    completeConfig(full, SETTINGS);
    return finish(full);
}
