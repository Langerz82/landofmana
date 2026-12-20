// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors

// Startup warnings for connections that would cross the network without
// HTTPS. The login packet's password is encrypted with a key the server sends
// over the same connection, so on plain http anyone who can watch the traffic
// can read it -- and the gameserver<->userserver link carries user_password
// and every player save. Plain http is fine when both ends are on the same
// machine (or for local testing).

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '::ffff:127.0.0.1']);

export function isLoopback(host) {
    return LOOPBACK.has(String(host || '').trim().toLowerCase());
}

// what: e.g. 'Public listener'. reachable: true when the other end may be on
// another machine.
export function warnIfNoTls(what, protocol, reachable) {
    if (protocol === 'https' || !reachable) return;
    console.warn(
        '*** WARNING: ' + what + ' uses plain http. Passwords and session data ' +
            'can be read by anyone who can see the traffic. Use "https" (with ' +
            'https_cert/https_key) for a public server -- see HOSTING.md. ' +
            'Ignore this for local testing. ***'
    );
}
