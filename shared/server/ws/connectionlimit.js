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

// How many connections one address may have open at a time, and what counts as one
// address: also for the servers' other limits per address.

import net from 'net';

// An address as it is compared: IPv4 written as IPv6 is plain IPv4 again, and
// this machine is always 127.0.0.1.
export function normalizeIp(addr) {
    let ip = String(addr || '').trim();
    if (ip.startsWith('::ffff:')) ip = ip.slice(7); // IPv4-mapped IPv6
    if (ip === '::1') ip = '127.0.0.1'; // IPv6 loopback = localhost
    return ip;
}

// Who sent a web request: the address of the connection it came on or, where that
// is one of `trustedProxies` (a list; the "trusted_proxies" setting), the one that
// proxy says it came from.
// SECURITY: X-Forwarded-For is believed only as far as our own proxies wrote it. Each
// adds the address it was asked by at the end; what is before that, a client can
// have made up.
export function clientAddress(req, trustedProxies) {
    let addr = String((req.socket && req.socket.remoteAddress) || '');
    if (!trustedProxies || trustedProxies.length === 0) return addr;
    const trusted = new Set(trustedProxies.map(normalizeIp));
    const hops = String(req.headers['x-forwarded-for'] || '').split(',');
    while (trusted.has(normalizeIp(addr)) && hops.length > 0) {
        const hop = hops.pop().trim();
        if (!net.isIP(hop)) break;
        addr = hop;
    }
    return addr;
}

// This machine or its own network. Behind a reverse proxy that is where every
// player seems to come from, so these aren't limited.
const LOCAL_IP = /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|f[cd][0-9a-f]{2}:|fe80:)/i;

// What is counted together: an IPv4 address, or the network (the first 64 bits)
// of an IPv6 one, as one home has all the addresses in it.
function groupOf(ip) {
    if (!ip.includes(':')) return ip;
    const [head, tail] = ip.split('::').map((part) => (part ? part.split(':') : []));
    const zeros = tail ? new Array(Math.max(0, 8 - head.length - tail.length)).fill('0') : [];
    return [...head, ...zeros, ...(tail || [])].slice(0, 4).join(':');
}

// The key under which a limit counts an address.
export const addressGroup = (addr) => groupOf(normalizeIp(addr));

export default class ConnectionLimit {
    // max: 0 for no limit.
    constructor(max) {
        this.max = max;
        this.open = new Map(); // group -> connections
    }

    // Counts a new connection. Returns the function to call once it has closed, or
    // null if its address has too many already.
    enter(addr) {
        const ip = normalizeIp(addr);
        if (!(this.max > 0) || ip === '' || LOCAL_IP.test(ip)) return () => {};
        const group = addressGroup(ip);
        const count = this.open.get(group) || 0;
        if (count >= this.max) return null;
        this.open.set(group, count + 1);
        let left = false;
        return () => {
            if (left) return;
            left = true;
            const now = this.open.get(group) - 1;
            if (now > 0) this.open.set(group, now);
            else this.open.delete(group);
        };
    }
}
