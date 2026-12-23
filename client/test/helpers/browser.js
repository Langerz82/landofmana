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

// Just enough of a browser to import the client's modules in Node: the page's
// own <script> globals as stand-ins, and fetch() reading this folder's files.
// Import it before (dynamically) importing anything from js/. There's no real
// page: $() finds nothing, $(document).ready() never fires, so the login
// screen and the game itself aren't started.

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);

const define = (name, value) =>
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });

// Stands in for anything: every property, call and `new` gives itself back.
export function anything() {
    const target = function () {};
    const own = {};
    const proxy = new Proxy(target, {
        get(t, key) {
            if (key in own) return own[key];
            if (key === Symbol.toPrimitive) return () => '';
            if (key === Symbol.iterator) return function* () {};
            if (key === 'then') return undefined; // not a promise
            if (key === 'length') return 0;
            if (key === 'prototype') return t.prototype;
            return proxy;
        },
        set(t, key, value) {
            own[key] = value;
            return true;
        },
        apply: () => proxy,
        construct: () => proxy
    });
    return proxy;
}

define('window', globalThis);
define('self', globalThis);
define('navigator', { userAgent: 'node', platform: '' });
define('location', new URL('http://localhost/index.html'));
define('document', anything());
define('screen', { width: 1920, height: 1080 });
define('innerWidth', 1920);
define('innerHeight', 1080);
define('addEventListener', () => {});

const store = new Map();
define('localStorage', {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => void store.set(key, String(value)),
    removeItem: (key) => void store.delete(key)
});

define('fetch', async (url) => {
    const path = decodeURIComponent(String(url).split(/[?#]/)[0]);
    try {
        const text = await readFile(fileURLToPath(new URL(path, root)), 'utf8');
        return { ok: true, status: 200, statusText: 'OK', text: async () => text, json: async () => JSON.parse(text) };
    } catch (err) {
        return { ok: false, status: 404, statusText: err.message };
    }
});

const jQuery = () => anything();
jQuery.each = (items, fn) => {
    for (const key of Object.keys(items)) {
        if (fn.call(items[key], Array.isArray(items) ? Number(key) : key, items[key]) === false) break;
    }
    return items;
};
define('$', jQuery);

// Messages the client logged as errors, for tests to look at.
export const loggedErrors = [];
define('log', {
    level: 'error',
    setLevel() {},
    debug() {},
    info() {},
    error: (message) => void loggedErrors.push(String(message))
});

for (const name of ['Modernizr', 'JSZip', 'JSZipUtils', 'PIXI', 'CryptoJS', 'WebFont', 'VirtualJoystick', 'PxGamepad'])
    define(name, anything());

// socket.io: every io() call is kept in `sockets`, with what was sent on it.
// receive(event, ...args) acts as the server's side.
export const sockets = [];
define('io', (url) => {
    const handlers = {};
    const socket = {
        url,
        connected: true,
        sent: [],
        on: (event, fn) => void (handlers[event] = fn),
        send: (data) => void socket.sent.push(data),
        close() {},
        disconnect() {},
        receive: (event, ...args) => handlers[event](...args)
    };
    sockets.push(socket);
    return socket;
});
