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

import log from './log.js';

// Converted from AMD (define) to a native ES6 module.
const config = {};

// Master switch for verbose client-side debug logging -- mirrors the
// gameserver's G_DEBUG, driven by the config file's "debug": 0/1 key so it can
// be toggled per deployment without editing any .js file. Stays false if the
// config can't be loaded or has no "debug" key.
export let G_DEBUG = false;

// "debug": 1 -> every log.debug()/log.info() message shows in the console
// (log.js). Messages logged before this point were held by the logger and are
// flushed now.
const setLogLevel = function (debug) {
    log.setLevel(debug ? 'debug' : 'error');
};

// debug.html (local debugging, unbundled js/home.js) loads config_build.json;
// every other page -- index.html, or the bare folder URL that serves it -- is
// the production build and loads config_build_live.json.
const CONFIG_FILE = /(^|\/)debug\.html$/i.test(location.pathname)
    ? 'config_build.json'
    : 'config_build_live.json';

// Loaded before any module that imports this one runs (top-level await), so
// config.build is always set for them unless the file failed to load.
try {
    // (no-cache: the browser asks whether its copy is still the newest, or a
    // player could keep an old "version" and be told to update)
    const response = await fetch('./config/' + CONFIG_FILE, { cache: 'no-cache' });
    const json = await response.json();
    config.build = json;
    G_DEBUG = !!json.debug;
    setLogLevel(G_DEBUG);
} catch (err) {
    console.error('Failed to load config/' + CONFIG_FILE + ':', err);
    setLogLevel(false);
}

// Where mobile players get a new client after a version mismatch:
// "updatepage", else "updatepage-android" (the key the config files have, and
// the one the Godot client reads on Android), else '' for none.
// FIX: callers read config.build.updatepage, which the config files don't
// define, so the link said "undefined" and mobile players were redirected to
// a page called "undefined".
config.updatePage = function () {
    const b = config.build || {};
    return b.updatepage || b['updatepage-android'] || '';
};

config.waitForConfig = function (callback) {
    if (config.hasOwnProperty('build')) {
        callback();
        return true;
    }
    setTimeout(function () {
        config.waitForConfig(callback);
    }, 100);
    return false;
};

export default config;
